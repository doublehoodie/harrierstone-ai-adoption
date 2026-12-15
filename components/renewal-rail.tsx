import Link from "next/link"

export type RenewalTile = {
  id: string
  href: string
  when: string
  tool: string
  meta: string
}

export function RenewalRail({ tiles }: { tiles: RenewalTile[] }) {
  return (
    <div className="renewal-rail">
      {tiles.map((tile) => (
        <Link key={tile.id} href={tile.href} data-renewal="" className="renewal-tile">
          <span className="renewal-when">{tile.when}</span>
          <strong>{tile.tool}</strong>
          <span className="renewal-meta">{tile.meta}</span>
        </Link>
      ))}
    </div>
  )
}
