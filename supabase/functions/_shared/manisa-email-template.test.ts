import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { MANISA_LOGO_CONTENT_ID, renderManisaEmail } from "./manisa-email-template.ts";
import { MANISA_LOGO_BASE64 } from "./manisa-logo.ts";

Deno.test("Manisa template escapes plain text and preserves line breaks", () => {
  const html = renderManisaEmail("Hola <cliente> & equipo\nGracias", "text", `cid:${MANISA_LOGO_CONTENT_ID}`);
  assertStringIncludes(html, "Hola &lt;cliente&gt; &amp; equipo<br>Gracias");
  assertStringIncludes(html, `src="cid:${MANISA_LOGO_CONTENT_ID}"`);
  assertStringIncludes(html, "Manisa &middot; Atenci&oacute;n al cliente");
});

Deno.test("Manisa template preserves the approved HTML body", () => {
  const body = "<p>Hola <strong>cliente</strong> &amp; equipo</p>";
  assertStringIncludes(renderManisaEmail(body, "html", "/logo.png"), body);
});

Deno.test("embedded logo matches the actual Manisa asset", async () => {
  const expected = await Deno.readFile(new URL("../../../public/manisa-logo.png", import.meta.url));
  const actual = Uint8Array.from(atob(MANISA_LOGO_BASE64), (character) => character.charCodeAt(0));
  assertEquals(actual, expected);
});
