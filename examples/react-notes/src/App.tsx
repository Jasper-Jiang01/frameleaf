import NoteCard from './components/NoteCard'

const entries = [
  { id: '01', title: 'Cedar ridge', meta: '5.2 km · 1 h 40 min · Moderate' },
  { id: '02', title: 'Mossy creek', meta: '3.8 km · 1 h 10 min · Easy' }
]

export default function App() {
  return (
    <main className="page">
      <header className="topbar">
        <strong className="brand">◢ Field Notes</strong>
        <span className="subtitle">React 19 · Local visual editing sample</span>
      </header>
      <section className="grid">
        {entries.map((item) => (
          <NoteCard key={item.id} code={item.id} title={item.title} meta={item.meta} />
        ))}
      </section>
    </main>
  )
}
