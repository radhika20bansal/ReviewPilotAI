import { useMemo } from "react";
import Markdown, { defaultUrlTransform, type Components, type Options } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from "rehype-sanitize";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

const ID_PREFIX = "user-content-";

// Pull request descriptions are untrusted, so raw HTML is always sanitized after parsing.
const schema: SanitizeSchema = {
  ...defaultSchema,
  clobberPrefix: ID_PREFIX,
  strip: ["script", "style", "iframe", "object", "noscript", "template", "title", "svg"],
  tagNames: [...(defaultSchema.tagNames ?? []), "u", "mark", "caption"],
  attributes: {
    ...defaultSchema.attributes,
    "*": (defaultSchema.attributes?.["*"] ?? []).filter(
      (attribute) => attribute !== "accessKey" && attribute !== "tabIndex",
    ),
  },
  protocols: { ...defaultSchema.protocols, href: ["http", "https", "mailto"] },
};

// GitHub keeps single line breaks in pull request descriptions.
const remarkPlugins: Options["remarkPlugins"] = [remarkGfm, remarkBreaks];
const rehypePlugins: Options["rehypePlugins"] = [rehypeRaw, [rehypeSanitize, schema]];
const remarkRehypeOptions: Options["remarkRehypeOptions"] = { clobberPrefix: "" };

function resolveUrl(url: string, key: string, baseUrl: string): string {
  const safe = defaultUrlTransform(url);
  if (!safe) {
    return "";
  }
  if (key === "href" && safe.startsWith("#")) {
    // The sanitizer prefixes ids, so in-page links need the same prefix.
    const target = safe.slice(1);
    return target.startsWith(ID_PREFIX) ? safe : `#${ID_PREFIX}${target}`;
  }
  try {
    const resolved = new URL(safe, baseUrl);
    const allowed = key === "href" ? ["http:", "https:", "mailto:"] : ["http:", "https:"];
    return allowed.includes(resolved.protocol) ? resolved.href : "";
  } catch {
    return "";
  }
}

const components: Components = {
  a: ({ node: _node, href, children, ...props }) => {
    if (!href) {
      return <span>{children}</span>;
    }
    if (href.startsWith("#")) {
      return (
        <a {...props} href={href}>
          {children}
        </a>
      );
    }
    return (
      <a {...props} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  img: ({ node: _node, src, alt, ...props }) =>
    src ? (
      <img {...props} src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" />
    ) : alt ? (
      <span>{alt}</span>
    ) : null,
  input: ({ checked }) => <input type="checkbox" checked={Boolean(checked)} disabled readOnly />,
  table: ({ node: _node, ...props }) => (
    <div className="markdown-table">
      <table {...props} />
    </div>
  ),
};

type MarkdownContentProps = {
  content: string;
  // Relative links in a description point at GitHub, not at ReviewPilot routes.
  baseUrl: string;
};

export default function MarkdownContent({ content, baseUrl }: MarkdownContentProps) {
  return useMemo(
    () => (
      <div className="markdown-body">
        <Markdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          remarkRehypeOptions={remarkRehypeOptions}
          components={components}
          urlTransform={(url, key) => resolveUrl(url, key, baseUrl)}
        >
          {content}
        </Markdown>
      </div>
    ),
    [content, baseUrl],
  );
}
