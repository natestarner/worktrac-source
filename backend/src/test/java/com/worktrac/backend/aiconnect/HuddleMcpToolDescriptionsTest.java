package com.worktrac.backend.aiconnect;

import static org.assertj.core.api.Assertions.assertThat;

import io.modelcontextprotocol.server.McpStatelessServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import java.util.List;
import java.util.Locale;
import org.junit.jupiter.api.Test;

/**
 * What the Claude and ChatGPT directories check on every tool before listing it. Anthropic's review
 * reads a tool description that tells the model what to do -- "start here", "use X instead", call
 * another tool -- as a prompt-injection pattern, and both directories want a title and explicit
 * read-only / destructive / open-world hints on each tool. Steering belongs in the server's
 * {@code instructions} (application.yml), which exist for exactly that; a tool's description says
 * what the tool returns. No Spring context: the specifications are built from a bare instance.
 */
class HuddleMcpToolDescriptionsTest {

    private static final List<String> STEERING = List.of(
            "start here", "use it before", "call it before", "call this first", "use this first",
            "instead use", "use query_", "use get_", "use search_", "use list_", "you must", "always call");

    private final List<Tool> tools = new HuddleMcpTools(null, null, null, null, null, null, null, null,
            null, null, null, null, null, null, null, null, null)
            .huddleToolSpecifications().stream().map(SyncToolSpecification::tool).toList();

    @Test
    void descriptionsSayWhatTheToolReturnsAndNeverSteerTheModel() {
        List<String> names = tools.stream().map(Tool::name).toList();
        assertThat(tools).hasSize(9);
        for (Tool tool : tools) {
            String description = tool.description().toLowerCase(Locale.ROOT);
            for (String phrase : STEERING) {
                assertThat(description).as("%s's description steers the model (%s)", tool.name(), phrase)
                        .doesNotContain(phrase);
            }
            for (String other : names) {
                if (!other.equals(tool.name())) {
                    assertThat(description).as("%s's description names another tool", tool.name())
                            .doesNotContain(other);
                }
            }
        }
    }

    @Test
    void everyToolHasATitleAndExplicitReadOnlyHints() {
        for (Tool tool : tools) {
            assertThat(tool.title()).as(tool.name()).isNotBlank();
            assertThat(tool.annotations()).as(tool.name()).isNotNull();
            assertThat(tool.annotations().title()).as(tool.name()).isEqualTo(tool.title());
            assertThat(tool.annotations().readOnlyHint()).as(tool.name()).isTrue();
            assertThat(tool.annotations().destructiveHint()).as(tool.name()).isFalse();
            assertThat(tool.annotations().openWorldHint()).as(tool.name()).isFalse();
        }
    }
}
