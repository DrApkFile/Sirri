// "Demo club, run by the Sirri team": shown next to a club whose on-chain members include Sirri's
// demo operator (src/lib/demo/operator.ts), on /community and on the club's own page.
import { DEMO_LABEL } from "@/lib/demo/operator";

export function DemoTag() {
  return <span className="demo-tag">{DEMO_LABEL}</span>;
}
