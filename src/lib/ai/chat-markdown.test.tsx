import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown } from "@/app/site/[slug]/ChatMarkdown";
import { parseChatMarkdown, safeChatHref } from "./chat-markdown";

(globalThis as Record<string, unknown>).React = React;

const screenshot = [
  "I can't see the live calendar, so I'm not able to tell you if there's availability right now.",
  "But you can check in just a few seconds by tapping the **Book now** button in this chat!",
  "",
  "If you'd prefer to call, you can also reach out at **(412) 789-8775**.",
  "",
  "What service are you interested in?",
].join("\n");

test("safeChatHref allows https, mailto, and tel only", () => {
  assert.equal(safeChatHref("https://example.com/book")?.href, "https://example.com/book");
  assert.equal(safeChatHref("https://example.com/book")?.external, true);
  assert.equal(safeChatHref("mailto:hello@example.com")?.href, "mailto:hello@example.com");
  assert.equal(safeChatHref("tel:+1 (412) 789-8775")?.href, "tel:+14127898775");
  assert.equal(safeChatHref("http://example.com"), null);
  assert.equal(safeChatHref("javascript:alert(1)"), null);
  assert.equal(safeChatHref("https://user:pass@example.com"), null);
});

test("assistant markdown renders bold, italics, lists, breaks, and safe links", () => {
  const html = renderToStaticMarkup(<ChatMarkdown text={screenshot} />);
  assert.match(html, /<strong>Book now<\/strong>/);
  assert.match(html, /<strong>\(412\) 789-8775<\/strong>/);
  assert.doesNotMatch(html, /\*\*/);

  const rich = renderToStaticMarkup(
    <ChatMarkdown
      text={[
        "A *soft* finish.",
        "",
        "Services:",
        "- Knotless",
        "- Locs",
        "",
        "1. Pick a time",
        "2. Tap Book now",
        "",
        "See https://example.com/book.",
        "Email mailto:hello@example.com or tel:+14127898775.",
        "[Call](tel:+14127898775) and [site](https://example.com).",
        "Skip [this](javascript:alert(1)) and <img src=x onerror=alert(1)>.",
        "2 * 3 stays plain.",
      ].join("\n")}
    />,
  );
  assert.match(rich, /<em>soft<\/em>/);
  assert.match(rich, /<ul[^>]*>[\s\S]*<li>Knotless<\/li>/);
  assert.match(rich, /<ol[^>]*>[\s\S]*<li>Pick a time<\/li>/);
  assert.match(rich, /href="https:\/\/example.com\/book"/);
  assert.match(rich, /href="mailto:hello@example.com"/);
  assert.match(rich, /href="tel:\+14127898775"/);
  assert.match(rich, /rel="noopener noreferrer"/);
  assert.doesNotMatch(rich, /javascript:/);
  assert.doesNotMatch(rich, /<img/i);
  assert.match(rich, /&lt;img/);
  assert.doesNotMatch(rich, /href="http:/);
  assert.match(rich, /2 \* 3 stays plain/);
});

test("streaming hides an unclosed bold marker instead of flashing asterisks", () => {
  const partial = renderToStaticMarkup(<ChatMarkdown text="Tap the **Book now" streaming />);
  assert.match(partial, /<strong>Book now<\/strong>/);
  assert.doesNotMatch(partial, /\*\*/);

  const opener = renderToStaticMarkup(<ChatMarkdown text="Tap the **" streaming />);
  assert.doesNotMatch(opener, /\*/);
  assert.match(opener, /Tap the/);

  const closed = renderToStaticMarkup(<ChatMarkdown text="Tap the **Book now**" streaming />);
  assert.match(closed, /<strong>Book now<\/strong>/);
  assert.doesNotMatch(closed, /\*\*/);

  const italic = parseChatMarkdown("a *soft", { streaming: true });
  assert.equal(italic[0]?.type, "paragraph");
  if (italic[0]?.type === "paragraph") {
    assert.equal(italic[0].children.some((node) => node.type === "italic"), true);
  }
});
