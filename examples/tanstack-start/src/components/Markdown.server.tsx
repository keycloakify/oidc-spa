import "@tanstack/react-start/server-only";
import ReactMarkdown from "react-markdown";

export function Markdown({ children }: { children: string }) {
    return <ReactMarkdown>{children}</ReactMarkdown>;
}
