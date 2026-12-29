# Fills in Huddle's App Store version page: the text, the build and, when asked, the pictures and the
# reviewer's notes. Filling in never submits: that is submission.rb, a step of its own.
# Runbook: docs/app-store-listing-automation.md.
#
# Why this writes the text itself instead of calling fastlane's `deliver` for everything. deliver 2.240.1:
#   - renames a version that is WAITING FOR REVIEW to the new number instead of making a new one;
#   - turns "sign-in required" off when it is given reviewer notes without the demo login;
#   - deletes any file attached for the reviewer;
#   - only attaches a build while submitting.
# deliver still uploads the pictures (retries, checksums, order), called from the lane.

require "spaceship"
require "deliver"
require "digest"

module Listing
  class Problem < StandardError; end

  LOCALE = "en-US"
  FOLDER = File.join(__dir__, "listing")
  State = Spaceship::ConnectAPI::AppStoreVersion::AppVersionState

  # Not with Apple, so safe to change.
  EDITABLE = [State::PREPARE_FOR_SUBMISSION, State::DEVELOPER_REJECTED, State::REJECTED,
              State::METADATA_REJECTED, State::INVALID_BINARY].freeze
  FINISHED = [State::READY_FOR_DISTRIBUTION, State::REPLACED_WITH_NEW_VERSION].freeze

  VERSION_TEXT = { "description" => 4000, "keywords" => 100, "promotional_text" => 170, "whats_new" => 4000,
                   "support_url" => 255, "marketing_url" => 255 }.freeze
  APP_TEXT = { "name" => 30, "subtitle" => 30, "privacy_policy_url" => 255 }.freeze
  NOTES_LIMIT = 4000
  # What happens once Apple approves: live by itself, or held until someone releases it.
  RELEASES = { "automatic" => "AFTER_APPROVAL", "hold" => "MANUAL" }.freeze
  PICTURE_SETS = %w[APP_IPHONE_61 APP_IPAD_PRO_3GEN_129 APP_WATCH_SERIES_10].freeze

  # Everything a step may change in App Store Connect. Filling in can't submit, submitting can't change the
  # page, and neither can release a version or cancel a review, whatever this code (or deliver) tries. It is put
  # in place by `Listing.guard`, never on load: the signing and TestFlight lanes share this process's Fastfile.
  module WriteGuard
    ALLOWED = {
      check: { post: [], patch: [], delete: [] },
      fill_in: {
        post: %w[appStoreVersions appScreenshotSets appScreenshots],
        patch: %w[appStoreVersions appStoreVersionLocalizations appInfoLocalizations appStoreReviewDetails
                  appScreenshotSets appScreenshots],
        delete: %w[appScreenshotSets appScreenshots],
      },
      submit: { post: %w[reviewSubmissions reviewSubmissionItems], patch: %w[reviewSubmissions], delete: %w[reviewSubmissionItems] },
    }.freeze

    class << self
      attr_accessor :may
    end

    def self.check!(verb, path, body = nil)
      resource = path.to_s.sub(%r{\A/?v\d+/}, "").split("/").first
      # The same address cancels a review, so what is sent counts too.
      cancels = resource == "reviewSubmissions" && verb == :patch && body&.dig(:data, :attributes) != { submitted: true }
      return if ALLOWED.fetch(may).fetch(verb).include?(resource) && !cancels

      raise Problem, "Refused to #{verb} #{resource}: #{may == :check ? 'this is only a check' : "the #{may} step may not change that"}."
    end

    def post(path, *args, **options)
      WriteGuard.check!(:post, path)
      super
    end

    def patch(path, *args)
      WriteGuard.check!(:patch, path, args.first)
      super
    end

    def delete(path, *args)
      WriteGuard.check!(:delete, path)
      super
    end
  end

  def self.guard(may:)
    WriteGuard.may = may
    Spaceship::ConnectAPI::APIClient.prepend(WriteGuard)
  end

  # The listing's words, from the files beside this one. Needs no connection, so CI checks it on every PR.
  def self.text(version, folder: FOLDER)
    raise Problem, "The version must look like 2.4.0, got #{version.inspect}." unless version.to_s.match?(/\A\d+\.\d+(\.\d+)?\z/)

    limits = VERSION_TEXT.merge(APP_TEXT)
    words = limits.keys.to_h do |field|
      path = File.join(folder, field == "whats_new" ? "whats-new/#{version}.txt" : "#{field}.txt")
      raise Problem, "#{path.delete_prefix("#{folder}/")} is missing." unless File.exist?(path)

      [field, File.read(path, encoding: "UTF-8").strip]
    end
    words.each { |field, value| check_length(field, value, limits[field]) }
    words
  end

  def self.check_length(field, value, limit)
    raise Problem, "#{field} is empty." if value.empty?
    raise Problem, "#{field} is #{value.length} characters; Apple allows #{limit}." if value.length > limit
  end

  # One version of the app. `log` gets short lines that are safe on a public run log: never the reviewer's
  # notes, contact details or login.
  class Page
    def initialize(app:, version:, build:, release:, log:, notes_file: nil, pictures: nil, folder: FOLDER)
      @app = app or raise Problem, "This key can't see Huddle in App Store Connect."
      @number = version
      @build_number = build.to_s
      @release = RELEASES[release] or raise Problem, "release must be automatic or hold, got #{release.inspect}."
      @log = log
      @words = Listing.text(version, folder: folder)
      @notes = read_notes(notes_file)
      @pictures = count_pictures(pictures)
    end

    # Reads only. Says what filling in would do, and stops for anything that would stop it.
    def check
      open = open_version
      build
      @log.call(open ? "#{@number} already has a page (#{open.app_version_state}); it would be updated." : "#{@number} would be created.")
      source = open || latest_version
      changed = differences(VERSION_TEXT, localization(source)) + differences(APP_TEXT, app_localization)
      @log.call(changed.empty? ? "The text matches App Store Connect." : "Text that would change: #{changed.join(', ')}.")
      describe_review(source)
      describe_pictures(source)
    end

    # The version page with its text, its build and, if given, the reviewer's notes. Safe to run again.
    def fill_in
      open_version # stops first if something is with Apple
      chosen = build
      page = open_version || create_version
      page.update(attributes: { releaseType: @release }) unless page.release_type == @release
      @log.call("Once Apple approves: #{after_approval}.")

      localization(page).update(attributes: @words.slice(*VERSION_TEXT.keys))
      app_localization(editable: true).update(attributes: @words.slice(*APP_TEXT.keys))
      @log.call("Text filled in.")

      page.select_build(build_id: chosen.id)
      @log.call("Build #{@build_number} attached.")
      write_notes(page) if @notes
    end

    # Right after the upload, 2.5.0 had the 9 iPad pictures it should; minutes later a tenth had appeared. So
    # keep looking until the page has shown exactly the folder's pictures for five minutes, and take out copies.
    def settle_pictures(looks: 40, quiet: 10, wait: 30)
      good = 0
      looks.times do
        extra_pictures.each do |picture|
          picture.delete!
          @log.call("Took out an extra copy of #{picture.file_name}.")
        end
        # Counts every picture, also one that is still arriving and has no checksum yet.
        good = uploaded_pictures(open_version) == picture_files ? good + 1 : 0
        return if good == quiet

        Listing.pause(wait)
      end
      raise Problem, "The pictures on the #{@number} page never settled. Look at them in App Store Connect."
    end

    # Reads the page back. Raises unless it is complete and still asks the reviewer to sign in.
    def confirm
      finished_page
      @log.call("#{@number} is filled in and checked. It has NOT been submitted for review.")
    end

    # The page to send to Apple. Only reads, and raises unless everything on it is what was approved.
    def ready_to_submit
      page = finished_page
      # Apple would ask about it while submitting. The app answers in its Info.plist.
      raise Problem, "Build #{@build_number} doesn't say whether it uses encryption." if build.uses_non_exempt_encryption.nil?
      if @pictures && uploaded_pictures(page) != picture_files
        raise Problem, "The pictures on the #{@number} page aren't the ones in the private repository, or are in another order."
      end

      @log.call("Once Apple approves: #{after_approval}.")
      page
    end

    private

    def after_approval = @release == "MANUAL" ? "HELD until it is released by hand" : "goes live by itself"

    def finished_page
      page = open_version or raise Problem, "#{@number} has no page to check."
      wrong = differences(VERSION_TEXT, localization(page)) + differences(APP_TEXT, app_localization(editable: true))
      wrong << "what happens after approval" unless page.release_type == @release
      wrong << "build" unless page.get_build&.version == @build_number
      wrong << "copyright" if page.copyright.to_s.empty?
      wrong.concat(describe_review(page))
      wrong.concat(describe_pictures(page))
      raise Problem, "Not right on the #{@number} page: #{wrong.join(', ')}. Nothing was submitted." unless wrong.empty?

      page
    end

    def versions
      @app.get_app_store_versions(filter: { platform: "IOS" })
    end

    # The page being prepared, or nil. Stops while ANY version is with Apple: App Store Connect allows one
    # unreleased version at a time, and changing that one is never what this step is for.
    def open_version
      all = versions
      busy = all.reject { |v| (EDITABLE + FINISHED).include?(v.app_version_state) }
      unsent = busy.find { |v| v.app_version_state == State::READY_FOR_REVIEW }
      raise Problem, "#{unsent.version_string} is in a submission that was never sent. Send it or take it out in App Store Connect." if unsent
      unless busy.empty?
        raise Problem, "#{busy.map { |v| "#{v.version_string} is #{v.app_version_state}" }.join(', ')}. Wait until it is live, then run this again."
      end
      raise Problem, "#{@number} has already been released." if all.any? { |v| v.version_string == @number && FINISHED.include?(v.app_version_state) }

      open = all.select { |v| EDITABLE.include?(v.app_version_state) }
      other = open.find { |v| v.version_string != @number }
      raise Problem, "#{other.version_string} is still open in App Store Connect. Finish or delete it first." if other

      open.first
    end

    def latest_version
      versions.max_by { |v| Gem::Version.new(v.version_string) } or raise Problem, "Huddle has no version in App Store Connect."
    end

    def create_version
      Spaceship::ConnectAPI.post_app_store_version(app_id: @app.id, attributes: {
        versionString: @number, platform: "IOS", copyright: latest_version.copyright, releaseType: @release
      })
      @log.call("Created #{@number}.")
      Listing.patiently("the new page") { open_version }
    end

    def build
      found = Spaceship::ConnectAPI::Build.all(app_id: @app.id, version: @number, build_number: @build_number, platform: "IOS").first
      raise Problem, "There is no build #{@build_number} of #{@number} in TestFlight." unless found
      raise Problem, "Build #{@build_number} is #{found.processing_state}, not ready to attach." unless found.processing_state == "VALID"
      raise Problem, "Build #{@build_number} has expired." if found.expired

      found
    end

    def localization(version)
      only_english(version.get_app_store_version_localizations)
    end

    def app_localization(editable: false)
      info = if editable
               Listing.patiently("the app information") { @app.fetch_edit_app_info }
             else
               @app.fetch_edit_app_info || @app.fetch_live_app_info
             end
      raise Problem, "Can't read the app information." unless info

      only_english(info.get_app_info_localizations)
    end

    def only_english(localizations)
      return localizations.first if localizations.map(&:locale) == [LOCALE]

      raise Problem, "Expected the listing in #{LOCALE} only, found #{localizations.map(&:locale).join(', ')}."
    end

    def differences(fields, current)
      fields.keys.reject { |field| current.public_send(field).to_s.gsub("\r\n", "\n").strip == @words[field] }
    end

    def read_notes(path)
      return unless path
      raise Problem, "The reviewer notes file is missing." unless File.exist?(path)

      notes = File.read(path, encoding: "UTF-8").strip
      Listing.check_length("reviewer notes", notes, NOTES_LIMIT)
      notes
    end

    # How many pictures the folder holds for each screen size. The folder replaces every picture on the page,
    # so one without every required size stops here, before anything is changed.
    def count_pictures(path)
      return unless path

      @pictures_folder = path
      counts = Deliver::Loader.load_app_screenshots(path, false).map(&:display_type).tally
      missing = PICTURE_SETS - counts.keys
      raise Problem, "The pictures folder has none for #{missing.join(', ')}." unless missing.empty?

      counts
    end

    # Each screen size with its pictures' checksums in order: in the folder, and as Apple got them.
    def picture_files
      Deliver::Loader.load_app_screenshots(@pictures_folder, false).sort_by { |p| File.basename(p.path) }
                     .group_by(&:display_type).transform_values { |list| list.map { |p| Digest::MD5.file(p.path).hexdigest } }
    end

    def uploaded_pictures(version)
      localization(version).get_app_screenshot_sets.to_h do |set|
        [set.screenshot_display_type, (set.app_screenshots || []).map(&:source_file_checksum)]
      end.reject { |_, list| list.empty? }
    end

    # Second copies of a picture. Anything else that doesn't belong is left for a person to look at.
    def extra_pictures
      localization(open_version).get_app_screenshot_sets.flat_map do |set|
        (set.app_screenshots || []).select(&:source_file_checksum).group_by(&:source_file_checksum).values.flat_map { |copies| copies.sort_by { |p| p.complete? ? 0 : 1 }.drop(1) }
      end
    end

    # Only the notes are sent, so the login, the contact and "sign-in required" stay as they are.
    def write_notes(version)
      detail = review_detail(version) or raise Problem, "The page has no review information to add the notes to."
      begin
        detail.update(attributes: { "notes" => @notes })
      rescue StandardError => e
        raise Problem, "Apple refused the reviewer notes (#{e.class})." # its message could quote them
      end
      @log.call("Reviewer notes replaced (#{@notes.length} of #{NOTES_LIMIT} characters).")
    end

    def review_detail(version)
      version.fetch_app_store_review_detail
    end

    def describe_review(version)
      detail = review_detail(version)
      return ["review information"] unless detail

      signs_in = detail.demo_account_required && [detail.demo_account_name, detail.demo_account_password].none? { |v| v.to_s.empty? }
      notes = detail.notes.to_s.gsub("\r\n", "\n").strip
      @log.call("Reviewer sign-in: #{signs_in ? 'required and filled in' : 'NOT complete'}. Notes: #{notes.length} of #{NOTES_LIMIT} characters.")
      wrong = []
      wrong << "reviewer sign-in" unless signs_in
      wrong << "reviewer notes" if notes.empty? || (@notes && notes != @notes)
      wrong
    end

    def describe_pictures(version)
      sets = localization(version).get_app_screenshot_sets.to_h do |set|
        [set.screenshot_display_type, (set.app_screenshots || []).count(&:complete?)]
      end
      @log.call("Pictures: #{sets.map { |type, count| "#{type} #{count}" }.join(', ')}.")
      return PICTURE_SETS.select { |type| sets.fetch(type, 0).zero? }.map { |type| "pictures for #{type}" } unless @pictures

      sets.reject { |_, count| count.zero? } == @pictures ? [] : ["pictures (expected #{@pictures.values.sum})"]
    end
  end

  def self.pause(seconds) = sleep(seconds)

  # App Store Connect can take a moment to show what it was just asked to make.
  def self.patiently(what, tries: 6, wait: 10)
    tries.times do |attempt|
      found = yield
      return found if found

      pause(wait) unless attempt == tries - 1
    end
    raise Problem, "App Store Connect never showed #{what}."
  end
end
