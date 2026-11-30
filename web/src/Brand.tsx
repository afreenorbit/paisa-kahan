/** Paisa Kahan mark: a rupee inside a speech bubble — money, asked about by voice. */
export function BrandMark({ size = 36 }: { size?: number }) {
  return <svg className="pk-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <path d="M8 4h24a6 6 0 0 1 6 6v15a6 6 0 0 1-6 6H18l-8 6v-6H8a6 6 0 0 1-6-6V10a6 6 0 0 1 6-6z" fill="var(--teal)" />
    <path d="M14 11h13M14 16h13M14 11c6 0 9 2 9 5s-3 5-9 5l9 6" fill="none" stroke="var(--marigold)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function Brand({ caption = "पैसा कहाँ?", href = "/", className = "pk-brand" }: { caption?: string; href?: string; className?: string }) {
  return <a className={className} href={href}><BrandMark /><span><b>Paisa Kahan</b><small>{caption}</small></span></a>;
}
