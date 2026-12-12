import { formatVerified } from './format';

export function Disclaimer({ name, verifiedOn }: { name: string; verifiedOn: string }) {
  return (
    <aside aria-label="Disclaimer" className="text-[14px] leading-relaxed text-ink-subtle">
      <p>
        Raqm is not affiliated with, endorsed by or sponsored by {name}. {name} is a trademark of its owner and is used here only to identify the app being compared. Facts come from public
        sources linked above and were checked on {formatVerified(verifiedOn)}; they may have changed. Spot something out of date? Tell us and we will fix it.
      </p>
    </aside>
  );
}
