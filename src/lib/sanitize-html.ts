import DOMPurify from "dompurify";

// Centralized HTML sanitizer for untrusted markup (inbound email bodies,
// compose previews). Uses DOMPurify instead of the previous hand-rolled
// DOMParser pass, which missed protocol obfuscation (e.g. "java&#9;script:"),
// formaction/xlink:href vectors and <base> hijacking.
//
// DOMPurify hooks are global to the library instance; this module is the only
// consumer in the app, so registering at module scope is safe.
if (typeof window !== "undefined") {
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer nofollow");
    }
  });
}

const SANITIZE_CONFIG = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ["form", "input", "button", "select", "textarea", "base", "meta", "link"],
  FORBID_ATTR: ["formaction", "xlink:href", "srcset"],
};

export function sanitizeEmailHtml(html: string): string {
  if (typeof window === "undefined" || !html) return "";
  return String(DOMPurify.sanitize(html, SANITIZE_CONFIG));
}
