import { Check, Copy } from "lucide-react"
import { type ReactNode, useState } from "react"

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="my-1.5 overflow-hidden rounded-[6px] border border-border/80 bg-secondary/50">
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/60 px-2.5 py-1">
        <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
          title="Copy code"
        >
          {copied ? <Check size={10} /> : <Copy size={10} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="hrfna-scrollbar overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function renderInlineMarkdown(text: string): ReactNode[] {
  const pattern =
    /(\*\*\*[^*]+?\*\*\*|\*\*[^*]+?\*\*|`[^`\n]+`|\*[^*\n]+?\*|~~[^~]+?~~|\[[^\]]+\]\([^)]+\))/g
  const parts = text.split(pattern)
  return parts.map((part, i) => {
    if (part.startsWith("***") && part.endsWith("***") && part.length > 6) {
      return (
        <strong key={i} className="font-semibold italic text-foreground">
          {renderInlineMarkdown(part.slice(3, -3))}
        </strong>
      )
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {renderInlineMarkdown(part.slice(2, -2))}
        </strong>
      )
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded border border-border/70 bg-muted/80 px-1 py-0.5 font-mono text-[10.5px] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={i} className="italic text-muted-foreground">
          {renderInlineMarkdown(part.slice(1, -1))}
        </em>
      )
    }
    if (part.startsWith("~~") && part.endsWith("~~") && part.length > 4) {
      return (
        <span key={i} className="line-through text-muted-foreground">
          {renderInlineMarkdown(part.slice(2, -2))}
        </span>
      )
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
        >
          {linkMatch[1]}
        </a>
      )
    }
    return part
  })
}

function isTableRow(line: string): boolean {
  const t = line.trim()
  return t.startsWith("|") && t.endsWith("|") && t.split("|").length >= 3
}

function isTableSeparator(line: string): boolean {
  const t = line.trim()
  if (!t.startsWith("|") || !t.endsWith("|")) return false
  const cells = t
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim())
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim())
}

export function MarkdownMessage({
  content,
  streaming = false,
}: {
  content: string
  streaming?: boolean
}) {
  if (!content && streaming) {
    return (
      <div className="flex items-center gap-1.5 py-1 text-xs text-muted-foreground">
        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary" />
        <span>Streaming response…</span>
      </div>
    )
  }

  // Match both closed ```...``` and streaming unclosed ```...$ blocks
  const segments = content.split(/(```[\s\S]*?(?:```|$))/g)

  return (
    <div className="ops-markdown flex flex-col gap-2 text-[12px] leading-[1.6] text-foreground">
      {segments.map((segment, segIdx) => {
        if (!segment) return null

        if (segment.startsWith("```")) {
          const isClosed = segment.endsWith("```") && segment.length >= 6
          const raw = isClosed ? segment.slice(3, -3) : segment.slice(3)
          const firstNewline = raw.indexOf("\n")
          const lang =
            firstNewline !== -1 ? raw.slice(0, firstNewline).trim() : ""
          const code = firstNewline !== -1 ? raw.slice(firstNewline + 1) : raw
          return (
            <CodeBlock
              key={segIdx}
              language={lang}
              code={code.replace(/\n$/, "")}
            />
          )
        }

        const lines = segment.split("\n")
        const blocks: ReactNode[] = []
        let i = 0

        while (i < lines.length) {
          const line = lines[i]
          const trimmed = line.trim()

          if (!trimmed) {
            i++
            continue
          }

          // Horizontal rule
          if (/^(---|\*\*\*|___)\s*$/.test(trimmed)) {
            blocks.push(<hr key={`hr-${i}`} className="ops-rule !my-1.5" />)
            i++
            continue
          }

          // Markdown table
          if (
            isTableRow(trimmed) &&
            i + 1 < lines.length &&
            isTableSeparator(lines[i + 1])
          ) {
            const headers = parseTableCells(trimmed)
            i += 2
            const rows: string[][] = []
            while (i < lines.length && isTableRow(lines[i])) {
              rows.push(parseTableCells(lines[i]))
              i++
            }
            blocks.push(
              <div
                key={`tbl-${i}`}
                className="hrfna-scrollbar my-1 overflow-x-auto rounded-[6px] border border-border/80"
              >
                <table className="ops-table !text-[11px]">
                  <thead>
                    <tr className="bg-secondary/60">
                      {headers.map((h, hIdx) => (
                        <th key={hIdx} className="!px-2.5 !py-1.5">
                          {renderInlineMarkdown(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, rIdx) => (
                      <tr key={rIdx}>
                        {headers.map((_, cIdx) => (
                          <td key={cIdx} className="!px-2.5 !py-1.5">
                            {renderInlineMarkdown(r[cIdx] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
            continue
          }

          // Headings
          const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
          if (headingMatch) {
            const level = headingMatch[1].length
            const textContent = headingMatch[2]
            const headingClass =
              level === 1
                ? "mt-2 first:mt-0 text-[14px] font-bold tracking-tight text-foreground border-b border-border/60 pb-1"
                : level === 2
                  ? "mt-2 first:mt-0 text-[13px] font-semibold tracking-tight text-foreground border-b border-border/50 pb-1"
                  : level === 3
                    ? "mt-1.5 first:mt-0 text-[12.5px] font-semibold text-foreground"
                    : "mt-1.5 first:mt-0 text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground"
            blocks.push(
              <div key={`h-${i}`} className={headingClass}>
                {renderInlineMarkdown(textContent)}
              </div>
            )
            i++
            continue
          }

          // Unordered list (supports nested indented sub-items)
          if (/^[-*+]\s+/.test(trimmed)) {
            const items: { text: string; subItems: string[] }[] = []
            while (i < lines.length) {
              const rawLine = lines[i]
              const tLine = rawLine.trim()
              if (!tLine) break
              const isSub =
                /^\s{2,}(?:[-*+]|\d+\.)\s+/.test(rawLine) && items.length > 0
              if (isSub) {
                items[items.length - 1].subItems.push(
                  tLine.replace(/^(?:[-*+]|\d+\.)\s+/, "")
                )
                i++
              } else if (/^[-*+]\s+/.test(tLine)) {
                items.push({
                  text: tLine.replace(/^[-*+]\s+/, ""),
                  subItems: [],
                })
                i++
              } else {
                break
              }
            }
            blocks.push(
              <ul
                key={`ul-${i}`}
                className="my-0.5 list-disc space-y-1.5 pl-4 marker:text-primary/80"
              >
                {items.map((item, idx) => (
                  <li key={idx} className="leading-[1.55]">
                    <span>{renderInlineMarkdown(item.text)}</span>
                    {item.subItems.length > 0 && (
                      <ul className="mt-1 list-circle space-y-1 pl-4 text-[11.5px] text-muted-foreground">
                        {item.subItems.map((sub, sIdx) => (
                          <li key={sIdx} className="leading-[1.5]">
                            {renderInlineMarkdown(sub)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )
            continue
          }

          // Ordered list (supports nested sub-items)
          if (/^\d+\.\s+/.test(trimmed)) {
            const items: { text: string; subItems: string[] }[] = []
            while (i < lines.length) {
              const rawLine = lines[i]
              const tLine = rawLine.trim()
              if (!tLine) break
              const isSub =
                /^\s{2,}(?:[-*+]|\d+\.)\s+/.test(rawLine) && items.length > 0
              if (isSub) {
                items[items.length - 1].subItems.push(
                  tLine.replace(/^(?:[-*+]|\d+\.)\s+/, "")
                )
                i++
              } else if (/^\d+\.\s+/.test(tLine)) {
                items.push({
                  text: tLine.replace(/^\d+\.\s+/, ""),
                  subItems: [],
                })
                i++
              } else {
                break
              }
            }
            blocks.push(
              <ol
                key={`ol-${i}`}
                className="my-0.5 list-decimal space-y-1.5 pl-4 marker:font-semibold marker:text-primary"
              >
                {items.map((item, idx) => (
                  <li key={idx} className="leading-[1.55]">
                    <span>{renderInlineMarkdown(item.text)}</span>
                    {item.subItems.length > 0 && (
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-[11.5px] text-muted-foreground">
                        {item.subItems.map((sub, sIdx) => (
                          <li key={sIdx} className="leading-[1.5]">
                            {renderInlineMarkdown(sub)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            )
            continue
          }

          // Blockquote
          if (trimmed.startsWith(">")) {
            const quoteLines: string[] = []
            while (i < lines.length && lines[i].trim().startsWith(">")) {
              quoteLines.push(lines[i].trim().replace(/^>\s?/, ""))
              i++
            }
            blocks.push(
              <blockquote
                key={`bq-${i}`}
                className="my-1 rounded-r-[5px] border-l-2 border-primary bg-secondary/40 px-3 py-1.5 text-[11.5px] italic text-muted-foreground"
              >
                {renderInlineMarkdown(quoteLines.join(" "))}
              </blockquote>
            )
            continue
          }

          // Standard paragraph
          blocks.push(
            <p key={`p-${i}`} className="leading-[1.6]">
              {renderInlineMarkdown(line)}
            </p>
          )
          i++
        }

        return (
          <div key={segIdx} className="flex flex-col gap-1.5">
            {blocks}
          </div>
        )
      })}
      {streaming && (
        <span
          className="inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-primary align-middle"
          aria-hidden="true"
        />
      )}
    </div>
  )
}
