import { Fragment, type ReactNode } from "react";
import { parseChatMarkdown, type ChatInlineNode } from "@/lib/ai/chat-markdown";

export function ChatMarkdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = parseChatMarkdown(text, { streaming });
  if (blocks.length === 0) return null;
  return (
    <>
      {blocks.map((block, index) => {
        if (block.type === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return (
            <Tag
              key={index}
              className={`${block.ordered ? "list-decimal" : "list-disc"} my-1 space-y-0.5 pl-5`}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInline(item)}</li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={index} className={index > 0 ? "mt-2" : undefined}>
            {renderInline(block.children)}
          </p>
        );
      })}
    </>
  );
}

function renderInline(nodes: ChatInlineNode[]): ReactNode {
  return nodes.map((node, index) => {
    if (node.type === "text") return <Fragment key={index}>{node.text}</Fragment>;
    if (node.type === "break") return <br key={index} />;
    if (node.type === "bold") return <strong key={index}>{renderInline(node.children)}</strong>;
    if (node.type === "italic") return <em key={index}>{renderInline(node.children)}</em>;
    return (
      <a
        key={index}
        href={node.href}
        className="underline underline-offset-2"
        {...(node.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {renderInline(node.children)}
      </a>
    );
  });
}
