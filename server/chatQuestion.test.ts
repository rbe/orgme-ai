// id: ADR-2026-12-26-dst
import { describe, expect, it } from "vitest";
import { parseChatRequest } from "./chatQuestion.ts";

const HELLO = [{ role: "user", content: "Hello" }];

describe("a chat request", () => {
  it("takes a text in parts, one stop text, and the newer name of the limit", () => {
    const { question, stream } = parseChatRequest({
      messages: [{ role: "developer", content: [{ type: "text", text: "a" }] }, ...HELLO],
      stop: "END",
      max_completion_tokens: 7,
      stream: true,
    });
    expect(stream).toBe(true);
    expect(question).toMatchObject({
      messages: [
        { role: "system", content: "a" },
        { role: "user", content: "Hello" },
      ],
      stop: ["END"],
      maxTokens: 7,
    });
  });

  it("takes a named tool", () => {
    const tool_choice = { type: "function", function: { name: "find" } };
    expect(parseChatRequest({ messages: HELLO, tool_choice }).question.toolChoice).toEqual({
      name: "find",
    });
  });

  it.each([
    [[], "not an object"],
    [{ messages: [] }, "messages is not a list"],
    [{ messages: [{ role: "robot", content: "x" }] }, "messages[0].role"],
    [{ messages: [{ role: "user", content: [{ type: "image_url" }] }] }, "not a text"],
    [{ messages: [{ role: "user", content: 1 }] }, "messages[0].content"],
    [{ messages: [{ role: "tool", content: "x" }] }, "tool_call_id"],
    [
      {
        messages: [
          { role: "assistant", tool_calls: [{ id: "a", function: { name: "f", arguments: "[" } }] },
        ],
      },
      "not a JSON object",
    ],
    [{ messages: [{ role: "assistant", tool_calls: [{}] }] }, "without an id"],
    [{ messages: HELLO, tools: [{}] }, "tools[0]"],
    [{ messages: HELLO, tools: {} }, "tools has"],
    [{ messages: HELLO, max_tokens: "100" }, "max_tokens has"],
    [{ messages: HELLO, stream: "true" }, "stream has"],
    [{ messages: HELLO, tool_choice: "any" }, "tool_choice"],
    [{ messages: HELLO, response_format: { type: "json_schema" } }, "response_format"],
  ])("refuses %j", (body, text) => {
    expect(() => parseChatRequest(body)).toThrow(text);
  });
});
