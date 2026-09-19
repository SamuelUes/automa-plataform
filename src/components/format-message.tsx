import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type MarkdownMessageProps = {
  content: string;
  className?: string;
};

export function MarkdownMessage({ content, className }: MarkdownMessageProps) {
  return (
    <div className={`prose prose-sm max-w-none break-words text-foreground dark:prose-invert prose-headings:tracking-tight prose-a:text-primary prose-pre:overflow-x-auto ${className || ""}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="mb-5 mt-2 text-2xl font-bold leading-tight tracking-tight text-foreground">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mb-4 mt-7 text-xl font-bold leading-tight tracking-tight text-foreground first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mb-3 mt-6 text-base font-bold leading-snug text-foreground first:mt-0">
              {children}
            </h3>
          ),
          h4: ({ children }) => (
            <h4 className="mb-2 mt-5 text-sm font-semibold leading-snug text-foreground first:mt-0">
              {children}
            </h4>
          ),
          p: ({ children }) => (
            <p className="my-3 leading-7 text-foreground/90 first:mt-0 last:mb-0">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="my-4 space-y-2 pl-6 leading-7 marker:text-primary">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="my-4 list-decimal space-y-2 pl-6 leading-7 marker:font-semibold marker:text-primary">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="pl-1 leading-7">
              {children}
            </li>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-5 border-l-2 border-primary/40 bg-primary/5 px-4 py-3 italic leading-7 text-foreground/75">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-6 border-border/70" />,
          table: ({ children }) => (
            <div className="my-5 overflow-x-auto rounded-lg border border-border/70">
              <table className="w-full min-w-[420px] border-collapse text-left text-sm">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-muted/70 text-xs uppercase tracking-wide text-muted-foreground">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-border/70 px-3 py-2.5 font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border/50 px-3 py-2.5 align-top leading-6 last:border-b-0">
              {children}
            </td>
          ),
          pre: ({ children }) => (
            <pre className="my-5 overflow-x-auto rounded-lg bg-slate-950 p-4 text-[13px] leading-6 text-slate-100 shadow-inner">
              {children}
            </pre>
          ),
          code: ({ className, children, ...props }) => (
            <code className={className || "rounded bg-muted px-1.5 py-0.5 text-[0.9em] font-medium text-primary"} {...props}>
              {children}
            </code>
          ),
          a: ({ href, children }) => (
            <a className="font-medium text-primary underline underline-offset-4 hover:text-primary/80" href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
