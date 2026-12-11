import { NavLink, Route, Routes } from 'react-router-dom'
import { BranchProvider, ErrorBox, useBranch } from './ui'
import Setup from './pages/Setup'
import Admission from './pages/Admission'
import Students from './pages/Students'
import StudentPage from './pages/StudentPage'
import Collections from './pages/Collections'

function Header() {
  const { branches, branch, select, error, reload } = useBranch()
  return (
    <header>
      <div className="bar">
        <h1>Student Fee ও Due Ledger</h1>
        <label className="branch-pick">
          আমার branch
          <select value={branch?.id ?? ''} onChange={e => select(e.target.value)} aria-label="Branch">
            <option value="">— branch বাছুন —</option>
            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      </div>
      <nav>
        <NavLink to="/" end>ভর্তি</NavLink>
        <NavLink to="/students">Student তালিকা</NavLink>
        <NavLink to="/collections">দৈনিক collection</NavLink>
        <NavLink to="/setup">Setup (admin)</NavLink>
      </nav>
      {error && <div className="wrap"><ErrorBox error={error} onRetry={reload} /></div>}
    </header>
  )
}

export default function App() {
  return (
    <BranchProvider>
      <Header />
      <main className="wrap">
        <Routes>
          <Route path="/" element={<Admission />} />
          <Route path="/students" element={<Students />} />
          <Route path="/students/:id" element={<StudentPage />} />
          <Route path="/collections" element={<Collections />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="*" element={<p>পাতাটি পাওয়া যায়নি।</p>} />
        </Routes>
      </main>
    </BranchProvider>
  )
}
