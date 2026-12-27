# Runs the real `listing` lane against a stand-in for App Store Connect, so no test can reach Apple.
#   cd frontend && bundle exec ruby fastlane/listing_test.rb
require "minitest/autorun"
require "json"
require "openssl"
require "tmpdir"
require "zlib"
require "fastlane"
require_relative "listing"
Fastlane.load_actions
Encoding.default_external = Encoding::UTF_8

# Holds versions, text, pictures and review details in memory, and records every request that changes something.
class FakeAppStoreConnect
  attr_reader :writes, :versions, :review, :text, :info, :sets
  attr_accessor :build_state

  def initialize
    @writes = []
    @ids = 0
    @build_state = "VALID"
    @versions = []
    @review = {}
    @text = {}
    @sets = {}
    @info = { "name" => "Old", "subtitle" => "Old", "privacyPolicyUrl" => "https://old", "locale" => "en-US" }
    add_version("2.3.0", "READY_FOR_DISTRIBUTION")
  end

  # A new version starts as a copy of the last one, without What's New, as in App Store Connect.
  def add_version(number, state, attributes = {})
    id = "v#{number}"
    old = @versions.last&.fetch("id")
    @versions << { "id" => id, "versionString" => number, "appVersionState" => state, "copyright" => "2026 Huddle", "build" => nil }.merge(attributes)
    @review[id] = (@review[old] || { "demoAccountRequired" => true, "demoAccountName" => "reviewer@example.test",
                                     "demoAccountPassword" => "SECRET-LOGIN", "notes" => "SECRET-NOTES" }).dup
    @text[id] = (@text[old] || { "locale" => "en-US", "description" => "Old" }).merge("whatsNew" => nil)
    @sets[id] = { "APP_IPHONE_61" => pictures(2), "APP_IPAD_PRO_3GEN_129" => pictures(2), "APP_WATCH_SERIES_10" => pictures(1) }
    id
  end

  def pictures(count)
    Array.new(count) { |i| { "id" => next_id, "fileName" => "old-#{i}.png", "sourceFileChecksum" => "old#{i}", "assetDeliveryState" => { "state" => "COMPLETE" } } }
  end

  def next_id
    "id#{@ids += 1}"
  end

  def version(id)
    @versions.find { |v| v["id"] == id }
  end

  def call(verb, path, query, body)
    @writes << [verb, path, body] unless verb == :get
    data = body && JSON.parse(body)["data"]
    attributes = data.is_a?(Hash) ? data["attributes"] || {} : {}
    case [verb, *path.split("/").reject(&:empty?).drop(1)]
    in [:get, "apps"] then many("apps", [{ "id" => "app", "bundleId" => "fitness.huddle.app", "name" => "Huddle", "primaryLocale" => "en-US" }])
    in [:get, "apps", _, "appStoreVersions"]
      states = query["filter[appVersionState]"]&.split(",")
      many("appStoreVersions", @versions.select { |v| states.nil? || states.include?(v["appVersionState"]) })
    in [:get, "apps", _, "appInfos"]
      many("appInfos", [{ "id" => "info", "state" => @versions.last["appVersionState"] }])
    in [:get, "appInfos", _, "appInfoLocalizations"] then many("appInfoLocalizations", [@info.merge("id" => "infotext")])
    in [:get, "builds"]
      known = query["filter[preReleaseVersion.version]"] == "2.4.0" && query["filter[version]"] == "90"
      known ? builds : many("builds", [])
    in [:get, "appStoreVersions", id, "build"] then one("builds", "id" => version(id)["build"], "version" => version(id)["build"] && "90")
    in [:get, "appStoreVersions", id, "appStoreVersionLocalizations"]
      many("appStoreVersionLocalizations", [@text[id].merge("id" => "text-#{id}")])
    in [:get, "appStoreVersions", id, "appStoreReviewDetail"]
      @review[id] ? one("appStoreReviewDetails", @review[id].merge("id" => "review-#{id}")) : one("appStoreReviewDetails", nil)
    in [:get, "appStoreVersionLocalizations", id, "appScreenshotSets"] then picture_sets(id.delete_prefix("text-"))
    in [:post, "appStoreVersions"]
      id = add_version(attributes["versionString"], "PREPARE_FOR_SUBMISSION", attributes)
      one("appStoreVersions", version(id))
    in [:patch, "appStoreVersions", id]
      version(id)["build"] = data.dig("relationships", "build", "data", "id") || version(id)["build"]
      version(id).merge!(attributes)
      one("appStoreVersions", version(id))
    in [:patch, "appStoreVersionLocalizations", id]
      one("appStoreVersionLocalizations", @text[id.delete_prefix("text-")].merge!(attributes).merge("id" => id))
    in [:patch, "appInfoLocalizations", id] then one("appInfoLocalizations", @info.merge!(attributes).merge("id" => id))
    in [:patch, "appStoreReviewDetails", id]
      one("appStoreReviewDetails", @review[id.delete_prefix("review-")].merge!(attributes).merge("id" => id))
    in [:delete, "appScreenshotSets", id]
      number, type = id.delete_prefix("set-").split("~")
      @sets[number].delete(type)
      nil
    in [:post, "appScreenshotSets"]
      number = data.dig("relationships", "appStoreVersionLocalization", "data", "id").delete_prefix("text-")
      type = attributes["screenshotDisplayType"]
      @sets[number][type] = []
      one("appScreenshotSets", "id" => "set-#{number}~#{type}", "screenshotDisplayType" => type)
    in [:post, "appScreenshots"]
      number, type = data.dig("relationships", "appScreenshotSet", "data", "id").delete_prefix("set-").split("~")
      picture = attributes.merge("id" => next_id, "uploadOperations" => [], "assetDeliveryState" => { "state" => "AWAITING_UPLOAD" })
      # Pictures upload in parallel and land in any order. Always the wrong one here, so putting them right is tested.
      @sets[number][type].push(picture).sort_by! { |p| p["fileName"] }.reverse!
      one("appScreenshots", picture)
    in [:patch, "appScreenshots", id]
      picture = @sets.values.flat_map(&:values).flatten.find { |p| p["id"] == id }
      picture.merge!(attributes, "assetDeliveryState" => { "state" => "COMPLETE" })
      one("appScreenshots", picture)
    in [:patch, "appScreenshotSets", id, "relationships", "appScreenshots"]
      number, type = id.delete_prefix("set-").split("~")
      @sets[number][type].sort_by! { |p| data.map { |d| d["id"] }.index(p["id"]) }
      nil
    in [:get, "appScreenshotSets", id] then one("appScreenshotSets", "id" => id)
    end
  end

  private

  def one(type, attributes)
    { "data" => attributes && resource(type, attributes) }
  end

  def many(type, list)
    { "data" => list.map { |attributes| resource(type, attributes) } }
  end

  def resource(type, attributes)
    { "type" => type, "id" => attributes["id"], "attributes" => attributes.except("id") }
  end

  def builds
    build = resource("builds", "id" => "build90", "version" => "90", "processingState" => @build_state, "expired" => false)
    build["relationships"] = { "preReleaseVersion" => { "data" => { "type" => "preReleaseVersions", "id" => "pre" } } }
    { "data" => [build], "included" => [resource("preReleaseVersions", "id" => "pre", "platform" => "IOS", "version" => "2.4.0")] }
  end

  def picture_sets(version_id)
    sets = @sets[version_id].map do |type, list|
      resource("appScreenshotSets", "id" => "set-#{version_id}~#{type}", "screenshotDisplayType" => type)
        .merge("relationships" => { "appScreenshots" => { "data" => list.map { |p| { "type" => "appScreenshots", "id" => p["id"] } } } })
    end
    { "data" => sets, "included" => @sets[version_id].values.flatten.map { |p| resource("appScreenshots", p) } }
  end
end

# Every request fastlane makes goes through Faraday, and from here on Faraday only knows the stand-in.
class FakeAdapter < Faraday::Adapter
  class << self
    attr_accessor :server
    def lock = (@lock ||= Mutex.new)
  end

  def call(env)
    super
    raise "Unexpected host #{env.url.host}" unless env.url.host == "api.appstoreconnect.apple.com"

    answer = self.class.lock.synchronize { self.class.server.call(env.method, env.url.path, URI.decode_www_form(env.url.query.to_s).to_h, env.request_body) }
    if answer
      save_response(env, 200, answer.to_json, { "Content-Type" => "application/json" })
    else
      save_response(env, 204, "", {}) # no body, so no content type either
    end
    @app.call(env)
  end
end
Faraday::Adapter.register_middleware(fake: FakeAdapter)
Faraday.default_adapter = :fake

class ListingTest < Minitest::Test
  WORDS = { "name" => "Huddle", "subtitle" => "Sub", "description" => "New words", "keywords" => "a,b", "promotional_text" => "Promo",
            "support_url" => "https://s", "marketing_url" => "https://m", "privacy_policy_url" => "https://p", "whats-new/2.4.0" => "New things" }.freeze

  def setup
    @apple = FakeAdapter.server = FakeAppStoreConnect.new
    @folder = Dir.mktmpdir
    FileUtils.mkdir_p(File.join(@folder, "whats-new"))
    WORDS.each { |file, words| write("#{file}.txt", words) }
    Listing.send(:remove_const, :FOLDER)
    Listing.const_set(:FOLDER, @folder)
    ENV.update("ASC_KEY_ID" => "key", "ASC_ISSUER_ID" => "issuer", "FASTLANE_SKIP_UPDATE_CHECK" => "1",
               "ASC_KEY_P8" => OpenSSL::PKey::EC.generate("prime256v1").to_pem)
  end

  def teardown
    FileUtils.rm_rf(@folder)
  end

  def write(file, words)
    path = File.join(@folder, file)
    FileUtils.mkdir_p(File.dirname(path))
    File.binwrite(path, words)
    path
  end

  # A plain PNG of the given size.
  def png(width, height, shade)
    chunk = ->(type, data) { [data.bytesize].pack("N") + type + data + [Zlib.crc32(type + data)].pack("N") }
    rows = ("\0".b + [shade].pack("C") * width) * height
    "\x89PNG\r\n\x1a\n".b + chunk.call("IHDR", [width, height, 8, 0, 0, 0, 0].pack("NNCCCCC")) + chunk.call("IDAT", Zlib.deflate(rows)) + chunk.call("IEND", "".b)
  end

  def lane(mode, **options)
    @log = capture_subprocess_io do
      Fastlane::FastFile.new(File.join(__dir__, "Fastfile")).runner.execute(:listing, :ios, { mode: mode, version: "2.4.0", build: "90", **options })
    end.join
  end

  def stopped(mode = "fill-in", **options)
    error = nil
    @log = capture_subprocess_io do
      error = assert_raises(FastlaneCore::Interface::FastlaneError) do
        Fastlane::FastFile.new(File.join(__dir__, "Fastfile")).runner.execute(:listing, :ios, { mode: mode, version: "2.4.0", build: "90", **options })
      end
    end.join
    error.message
  end

  def test_fills_in_a_new_version_and_leaves_the_reviewer_details_alone
    before = @apple.review["v2.3.0"].dup
    lane("fill-in")

    page = @apple.version("v2.4.0")
    assert_equal ["build90", "AFTER_APPROVAL", "2026 Huddle", "PREPARE_FOR_SUBMISSION"], page.values_at("build", "releaseType", "copyright", "appVersionState")
    assert_equal ["New words", "New things"], @apple.text["v2.4.0"].values_at("description", "whatsNew")
    assert_equal %w[Huddle Sub https://p], @apple.info.values_at("name", "subtitle", "privacyPolicyUrl")
    assert_equal before, @apple.review["v2.4.0"]
    assert_equal "Old", @apple.text["v2.3.0"]["description"]
    assert_equal 2, @apple.sets["v2.4.0"]["APP_IPHONE_61"].size
    refute(@apple.writes.any? { |_, path, _| path.match?(/submission|release|review/i) })
  end

  def test_running_twice_updates_the_same_version
    lane("fill-in")
    write("description.txt", "Newer words")
    lane("fill-in")
    assert_equal %w[2.3.0 2.4.0], @apple.versions.map { |v| v["versionString"] }
    assert_equal "Newer words", @apple.text["v2.4.0"]["description"]
  end

  def test_replaces_the_pictures_in_number_order
    folder = File.join(@folder, "pictures")
    [2, 1, 3].each { |n| write("pictures/en-US/iphone63-0#{n}.png", png(1206, 2622, n)) }
    [2, 1].each { |n| write("pictures/en-US/ipad-0#{n}.png", png(2064, 2752, n)) }
    write("pictures/en-US/watch-01.png", png(416, 496, 1))
    lane("fill-in", pictures: folder)
    assert_equal %w[iphone63-01.png iphone63-02.png iphone63-03.png], @apple.sets["v2.4.0"]["APP_IPHONE_61"].map { |p| p["fileName"] }
    assert_equal %w[ipad-01.png ipad-02.png], @apple.sets["v2.4.0"]["APP_IPAD_PRO_3GEN_129"].map { |p| p["fileName"] }
    assert_equal %w[watch-01.png], @apple.sets["v2.4.0"]["APP_WATCH_SERIES_10"].map { |p| p["fileName"] }
    assert_equal 2, @apple.sets["v2.3.0"]["APP_IPHONE_61"].size
  end

  def test_a_picture_folder_without_ipad_pictures_changes_nothing
    write("pictures/en-US/iphone63-01.png", png(1206, 2622, 1))
    assert_match(/none for APP_IPAD_PRO_3GEN_129, APP_WATCH_SERIES_10/, stopped(pictures: File.join(@folder, "pictures")))
    assert_empty @apple.writes
  end

  def test_new_reviewer_notes_keep_the_sign_in_and_never_reach_the_log
    lane("fill-in", notes: write("notes.txt", "PRIVATE-NOTES"))
    assert_equal ["PRIVATE-NOTES", true, "SECRET-LOGIN"], @apple.review["v2.4.0"].values_at("notes", "demoAccountRequired", "demoAccountPassword")
    sent = @apple.writes.find { |_, path, _| path.include?("appStoreReviewDetails") }
    assert_equal ["notes"], JSON.parse(sent.last)["data"]["attributes"].keys
    refute_match(/PRIVATE-NOTES|SECRET|reviewer@/, @log)
  end

  def test_changes_nothing_while_a_version_is_with_apple
    %w[WAITING_FOR_REVIEW IN_REVIEW PENDING_DEVELOPER_RELEASE SOMETHING_NEW].each do |state|
      @apple.versions.last["appVersionState"] = state
      assert_match(/2.3.0 is #{state}/, stopped)
    end
    assert_empty @apple.writes
    assert_equal %w[2.3.0], @apple.versions.map { |v| v["versionString"] }
  end

  def test_never_renames_another_open_version
    @apple.add_version("2.3.1", "PREPARE_FOR_SUBMISSION")
    assert_match(/2.3.1 is still open/, stopped)
    assert_empty @apple.writes
  end

  def test_a_missing_or_unfinished_build_changes_nothing
    assert_match(/no build 91/, stopped(build: "91"))
    @apple.build_state = "PROCESSING"
    assert_match(/PROCESSING/, stopped)
    assert_empty @apple.writes
  end

  def test_missing_whats_new_or_text_over_the_limit_changes_nothing
    write("subtitle.txt", "x" * 31)
    assert_match(/subtitle is 31 characters; Apple allows 30/, stopped)
    write("subtitle.txt", "Sub")
    File.delete(File.join(@folder, "whats-new/2.4.0.txt"))
    assert_match(%r{whats-new/2.4.0.txt is missing}, stopped)
    assert_empty @apple.writes
  end

  def test_fails_loudly_if_the_reviewer_would_have_no_login
    @apple.review["v2.3.0"]["demoAccountRequired"] = false
    assert_match(/reviewer sign-in/, stopped)
  end

  def test_check_only_reads
    lane("check")
    assert_empty @apple.writes
    assert_match(/2.4.0 would be created/, @log)
    refute_match(/SECRET|reviewer@/, @log)
  end

  def test_submitting_and_releasing_are_refused
    Listing.guard(writing: true)
    Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.create(key_id: "k", issuer_id: "i", key: ENV.fetch("ASC_KEY_P8"))
    app = Spaceship::ConnectAPI::App.find("fitness.huddle.app")
    version = app.get_live_app_store_version
    assert_raises(Listing::Problem) { app.create_review_submission(platform: "IOS") }
    assert_raises(Listing::Problem) { version.create_app_store_version_submission }
    assert_raises(Listing::Problem) { version.create_app_store_version_release_request }
    assert_raises(Listing::Problem) { Spaceship::ConnectAPI.client.tunes_request_client.delete("v1/appStoreVersions/v2.3.0") }
    Listing.guard(writing: false)
    assert_raises(Listing::Problem) { version.update(attributes: { copyright: "x" }) }
    assert_empty @apple.writes
  end
end

# The real words in fastlane/listing, for every version that has What's New text.
class ListingTextTest < Minitest::Test
  folder = File.join(__dir__, "listing")
  Dir[File.join(folder, "whats-new", "*.txt")].each do |path|
    version = File.basename(path, ".txt")
    define_method("test_text_for_#{version}_fits_apples_limits") { Listing.text(version, folder: folder) }
  end
end
