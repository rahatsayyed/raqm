const LINES = ['Every spend.', 'Zero typing.'];

const corner = 'bracket-in absolute size-3 border-white/80';

export function HeroTitle() {
  return (
    <div className="relative px-3 py-4 sm:px-10">
      <span aria-hidden="true" className={`${corner} left-0 top-0 border-l border-t`} />
      <span aria-hidden="true" className={`${corner} right-0 top-0 border-r border-t`} />
      <span aria-hidden="true" className={`${corner} bottom-0 left-0 border-b border-l`} />
      <span aria-hidden="true" className={`${corner} bottom-0 right-0 border-b border-r`} />
      <h1
        aria-label={LINES.join(' ')}
        className="text-[clamp(3.5rem,15vw,4.25rem)] font-light sm:text-[clamp(3rem,min(10vw,17lvh),8.5rem)] leading-[0.96] tracking-[0] text-white"
      >
        {LINES.map((line, i) => (
          <span key={line} aria-hidden="true" className="-mb-[0.14em] block overflow-hidden whitespace-nowrap pb-[0.14em]">
            <span style={{ '--li': i } as React.CSSProperties} className="line-in block">
              {line}
            </span>
          </span>
        ))}
      </h1>
    </div>
  );
}
