# Sends a filled-in version to App Review, the way fastlane's `deliver` does (Apple's reviewSubmissions API):
# open a submission, put the version in it, submit it. `deliver` itself isn't used because it would attach a
# build first and go on without comparing the page. Runbook: docs/app-store-listing-automation.md.

require_relative "listing"

module Listing
  class Submission
    BY_HAND = "Submit it by hand at https://appstoreconnect.apple.com, which works in a phone's browser too."
    SENT = %w[WAITING_FOR_REVIEW IN_REVIEW].freeze
    Versions = Spaceship::ConnectAPI::AppStoreVersion
    Submissions = Spaceship::ConnectAPI::ReviewSubmission

    def initialize(app:, page:, log:)
      @app = app
      @page = page
      @log = log
    end

    def run(submit:)
      version = @page.ready_to_submit
      draft = empty_draft
      return @log.call("#{version.version_string} is ready to submit. It has NOT been submitted.") unless submit

      draft ||= apple("open a submission", version) { @app.create_review_submission(platform: "IOS") }
      item = apple("add the version to the submission", version) do
        draft.add_app_store_version_to_review_items(app_store_version_id: version.id)
      end
      send_to_apple(version, draft, item)
    end

    private

    # An unsent submission with nothing in it can be used. One with something in it was made by somebody else.
    def empty_draft
      if @app.get_in_progress_review_submission(platform: "IOS")
        raise Problem, "Another submission is already with Apple, or waits for an answer. Finish that one in App Store Connect first."
      end

      draft = @app.get_ready_review_submission(platform: "IOS", includes: "items")
      return draft if draft.nil? || (draft.items || []).empty?

      raise Problem, "There is already an unsent submission with something in it. Look at it in App Store Connect first. Nothing was submitted."
    end

    def send_to_apple(version, draft, item)
      Listing.patiently("the version as ready for review") do
        Versions.get(app_store_version_id: version.id).app_version_state == Versions::AppVersionState::READY_FOR_REVIEW
      end
      draft.submit_for_review
      accepted = true
      Listing.patiently("the submission as sent") { sent?(draft) }
      @log.call("#{version.version_string} was SUBMITTED to Apple and is waiting for review.")
    rescue StandardError => e
      # An answer can get lost on the way back, so ask before saying it failed, and before undoing anything.
      state = begin
        Submissions.get(review_submission_id: draft.id).state
      rescue StandardError
        nil
      end
      return @log.call("#{version.version_string} was SUBMITTED to Apple (#{state}).") if SENT.include?(state)
      if accepted || state != "READY_FOR_REVIEW"
        raise Problem, "#{reason(e)} It isn't known whether it was submitted: look in App Store Connect before trying again."
      end

      raise Problem, "Not submitted. #{reason(e)} #{take_back(item)} #{BY_HAND}"
    end

    def sent?(draft)
      SENT.include?(Submissions.get(review_submission_id: draft.id).state)
    end

    # Out of the submission again, so the page can be edited and this can be run again.
    def take_back(item)
      Spaceship::ConnectAPI.client.tunes_request_client.delete("v1/reviewSubmissionItems/#{item.id}")
      "The page is as it was."
    rescue StandardError
      "The version is still in an unsent submission: finish or remove it in App Store Connect."
    end

    def apple(what, version)
      yield
    rescue StandardError => e
      raise Problem, "Couldn't #{what}. #{reason(e)} Nothing was submitted. #{page_now(version)} #{BY_HAND}"
    end

    # Asked again, because an error can also mean that only the answer got lost.
    def page_now(version)
      return "The page is as it was." if EDITABLE.include?(Versions.get(app_store_version_id: version.id).app_version_state)

      "The version may be in an unsent submission: finish or remove it in App Store Connect."
    rescue StandardError
      "The page couldn't be read again: look at it in App Store Connect."
    end

    # Only submission calls end up here, and those carry no reviewer details, so Apple's words can be shown.
    def reason(error)
      return error.message if error.is_a?(Problem)
      return "This key isn't allowed to submit." if error.is_a?(Spaceship::AccessForbiddenError)

      "Apple said: #{error.message.to_s.strip}"
    end
  end
end
