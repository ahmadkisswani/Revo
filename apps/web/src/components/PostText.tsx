import { splitTags } from "@revo/contracts";
import { Link } from "react-router";

/** A post's words with each #tag as a link to its page (ADR 0038). */
export function PostText({ text }: { text: string }) {
  return (
    <>
      {splitTags(text).map((part, i) =>
        part.tag ? (
          <Link key={i} to={`/tags/${encodeURIComponent(part.tag)}`} className="tag-link">
            {part.text}
          </Link>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
