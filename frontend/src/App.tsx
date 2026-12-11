import { NavLink, Route, Routes } from 'react-router-dom'
import { Boundary, BranchProvider, ErrorBox, ToastProvider, useBranch } from './ui'
import Setup from './pages/Setup'
import Admission from './pages/Admission'
import Students from './pages/Students'
import StudentPage from './pages/StudentPage'
import Collections from './pages/Collections'

function Header() {
  const { branches, branch, select, error, reload } = useBranch()
  return (
    <header className="top">
      <div className="bar">
        <div className="brand">
          <span className="logo" aria-hidden>৳</span>
          <div><h1>Student Fee ও Due Ledger</h1><small>ফি, payment ও বাকির হিসাব</small></div>
        </div>
        <label className={'branch-pick' + (branch ? '' : ' need')}>
          <span>আপনার branch</span>
          <select value={branch?.id ?? ''} onChange={e => select(e.target.value)} aria-label="Branch">
            <option value="">— branch বাছুন —</option>
            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      </div>
      <nav className="tabs" aria-label="প্রধান মেনু">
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
    <ToastProvider>
      <BranchProvider>
        <Header />
        <main className="wrap">
          <Boundary>
            <Routes>
              <Route path="/" element={<Admission />} />
              <Route path="/students" element={<Students />} />
              <Route path="/students/:id" element={<StudentPage />} />
              <Route path="/collections" element={<Collections />} />
              <Route path="/setup" element={<Setup />} />
              <Route path="*" element={<div className="card center"><h2>পাতাটি পাওয়া যায়নি</h2></div>} />
            </Routes>
          </Boundary>
        </main>
      </BranchProvider>
    </ToastProvider>
  )
}
