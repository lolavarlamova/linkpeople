// Server-side QR rendering as inline SVG (no client-side scripts, nothing loaded
// from third-party domains). Used by /api/phone-link and /api/order-qr.
//
// Dependency: qrcode (pure JS, battle-tested). Vercel installs it on deploy.
import QRCode from "qrcode";

/**
 * Render `text` (a login URL) as an SVG string.
 * Error-correction level M tolerates minor camera noise while staying compact.
 */
export async function qrSvg(text) {
  return QRCode.toString(String(text), {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 1,
    width: 240,
    color: { dark: "#0b0d0f", light: "#ffffff" },
  });
}
