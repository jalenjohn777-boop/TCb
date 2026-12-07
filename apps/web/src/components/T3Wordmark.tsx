import type { SVGProps } from "react";

/** TCb placeholder mark until TCb has its own logo; T3's logo is not TCb's to use. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 64 32" xmlns="http://www.w3.org/2000/svg">
      <text
        x="0"
        y="26"
        fontFamily="system-ui, 'Segoe UI', sans-serif"
        fontSize="30"
        fontWeight="700"
        fill="currentColor"
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"TCb"}
      </text>
    </svg>
  );
}
