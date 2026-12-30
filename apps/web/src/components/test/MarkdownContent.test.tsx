import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MarkdownContent from "../MarkdownContent";

const renderMarkdown = (content: string) =>
  render(<MarkdownContent content={content} baseUrl="https://github.com/acme/web-app/pull/42" />);

describe("MarkdownContent", () => {
  it("renders GitHub-flavoured Markdown", () => {
    const { container } = renderMarkdown(
      [
        "## Summary",
        "",
        "Fixes **checkout** in `cart.ts`.",
        "Second line",
        "",
        "- [x] Added tests",
        "- [ ] Updated docs",
        "",
        "| File | Change |",
        "| --- | --- |",
        "| cart.ts | edit |",
        "",
        "```ts",
        "const a = '<b>';",
        "```",
      ].join("\n"),
    );

    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();
    expect(screen.getByText("checkout").tagName).toBe("STRONG");
    expect(container.querySelector("br")).not.toBeNull();
    const [done, todo] = screen.getAllByRole("checkbox");
    expect(done).toBeChecked();
    expect(done).toBeDisabled();
    expect(todo).not.toBeChecked();
    expect(screen.getByRole("cell", { name: "edit" })).toBeInTheDocument();
    expect(container.querySelector("pre code")).toHaveTextContent("const a = '<b>';");
  });

  it("renders embedded HTML and hides comments", () => {
    const { container } = renderMarkdown(
      "<!-- template hint -->\n\n<details>\n<summary>Release notes</summary>\n\n- **Fixed** a bug\n\n</details>\n\n<p>Hello <b>there</b></p>",
    );

    expect(container).not.toHaveTextContent("template hint");
    expect(container).not.toHaveTextContent("<details>");
    expect(screen.getByText("Release notes").tagName).toBe("SUMMARY");
    expect(container.querySelector("details li strong")).toHaveTextContent("Fixed");
    expect(screen.getByText("there").tagName).toBe("B");
  });

  it("removes unsafe HTML", () => {
    const { container } = renderMarkdown(
      [
        "<script>alert(1)</script>",
        "<style>body { display: none }</style>",
        '<iframe src="https://evil.example"></iframe>',
        '<img src="https://example.com/a.png" alt="shot" onerror="alert(1)" style="position:fixed">',
        '<a href="javascript:alert(1)">bad</a>',
        "",
        "[also bad](javascript:alert(1))",
      ].join("\n\n"),
    );

    expect(container.querySelector("script, style, iframe")).toBeNull();
    expect(container).not.toHaveTextContent("display: none");
    const image = screen.getByAltText("shot");
    expect(image).not.toHaveAttribute("onerror");
    expect(image).not.toHaveAttribute("style");
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
    expect(screen.getByText("bad")).toBeInTheDocument();
  });

  it("opens links in a new tab and resolves relative links on GitHub", () => {
    renderMarkdown("[docs](https://example.com/docs) [issue](/acme/web-app/issues/1)");

    const docs = screen.getByRole("link", { name: "docs" });
    expect(docs).toHaveAttribute("target", "_blank");
    expect(docs).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "issue" })).toHaveAttribute(
      "href",
      "https://github.com/acme/web-app/issues/1",
    );
  });

  it("keeps footnote links working", () => {
    const { container } = renderMarkdown("Note[^1]\n\n[^1]: Details");
    const href = container.querySelector("a[data-footnote-ref]")?.getAttribute("href") ?? "";
    expect(href.startsWith("#")).toBe(true);
    expect(container.querySelector(`[id="${href.slice(1)}"]`)).not.toBeNull();
  });
});
