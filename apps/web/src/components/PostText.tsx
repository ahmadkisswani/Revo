import { splitTags } from "@revo/contracts";
import { Link } from "react-router";
import { textDir } from "../lib/bidi";
import "../styles/bidi.css";

/**
 * A post's words with each #tag as a link to its page (ADR 0038). Each tag is its own island with
 * the direction of its word (ADR 0071), so Arabic text around it can't draw "#sundayrun" as
 * "sundayrun#", and an Arabic tag in English text keeps its # in front.
 */
export function PostText({ text }: { text: string }) {
  return (
    <>
      {splitTags(text).map((part, i) =>
        part.tag ? (
          <Link
            key={i}
            to={`/tags/${encodeURIComponent(part.tag)}`}
            className="tag-link"
            dir={textDir(part.tag) ?? "auto"}
          >
            {part.text}
          </Link>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
