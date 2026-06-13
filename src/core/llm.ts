import Anthropic from "@anthropic-ai/sdk";
import { config, hasLLM } from "./config.ts";

export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface LLMTurn {
  role: "user" | "assistant";
  content: string | Anthropic.ContentBlockParam[];
}

export interface CompleteOpts {
  system: string;
  messages: LLMTurn[];
  tools?: ToolDef[];
  model?: "brain" | "cheap";
  maxTokens?: number;
}

export interface CompleteResult {
  text: string;
  toolCalls: ToolCall[];
  stopReason: string;
  raw?: Anthropic.Message;
}

/**
 * Thin LLM client. With ANTHROPIC_API_KEY set it talks to Claude; without it,
 * complete() throws and callers must use their deterministic demo fallback
 * (gated on hasLLM()). Keeping the fallback at the call site keeps demo
 * behavior honest — no fake "AI" answers from a canned mock.
 */
class AnthropicLLM {
  private client = new Anthropic({ apiKey: config.anthropicApiKey });

  async complete(opts: CompleteOpts): Promise<CompleteResult> {
    if (!hasLLM()) throw new Error("no ANTHROPIC_API_KEY — caller should use its demo fallback");
    const model = opts.model === "cheap" ? config.modelCheap : config.modelBrain;
    const msg = await this.client.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 2048,
      system: opts.system,
      messages: opts.messages as Anthropic.MessageParam[],
      tools: opts.tools as Anthropic.Tool[] | undefined,
    });
    const text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    const toolCalls = msg.content
      .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
      .map((b) => ({ id: b.id, name: b.name, input: b.input as Record<string, unknown> }));
    return { text, toolCalls, stopReason: msg.stop_reason ?? "end_turn", raw: msg };
  }
}

export const llm = new AnthropicLLM();
export { hasLLM };
