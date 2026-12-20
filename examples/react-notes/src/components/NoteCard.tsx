import { useState } from 'react'

interface NoteCardProps {
  code?: string
  title?: string
  meta?: string
}

export default function NoteCard({
  code = '01',
  title = 'Cedar ridge',
  meta = '5.2 km · 1 h 40 min · Moderate'
}: NoteCardProps) {
  const [likes, setLikes] = useState(0)

  return (
    <article className="card">
      <div className="eyebrow">FIELD NOTE / {code}</div>
      <h2 className="title">{title}</h2>
      <p className="meta">{meta}</p>
      <div className="actions">
        <button className="save" onClick={() => setLikes((count) => count + 1)}>
          {likes > 0 ? `Liked (${likes})` : 'Like note'}
        </button>
        <span className={likes > 0 ? 'status active' : 'status'}>
          {likes > 0 ? 'Saved locally' : 'Ready'}
        </span>
      </div>
    </article>
  )
}
