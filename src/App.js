import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import Login from './components/Login';
import AdminDashboard from './pages/AdminDashboard';
import GuardDashboard from './pages/GuardDashboard';

function App() {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      try {
        if (currentUser) {
          setUser(currentUser);
          const userSnap = await getDoc(doc(db, 'users', currentUser.uid));
          if (userSnap.exists()) {
            setRole(userSnap.data().role);
          } else {
            const guardSnap = await getDoc(doc(db, 'guards', currentUser.uid));
            setRole(guardSnap.exists() ? 'guard' : null);
          }
        } else {
          setUser(null);
          setRole(null);
        }
      } catch (err) {
        console.error('Auth error:', err);
        setUser(null);
        setRole(null);
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        background: '#050c1a',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 20,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif",
      }}>
        <img src="/logo1.png" alt="OneGuard" style={{ width: 56, height: 56, objectFit: 'contain', borderRadius: 14, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', padding: 8 }} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 18, color: '#fff', fontWeight: 700, letterSpacing: '-0.3px' }}>OneGuard</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Loading operations…</div>
        </div>
        <div style={{ width: 180, height: 2, background: 'rgba(255,255,255,0.06)', borderRadius: 2, overflow: 'hidden' }}>
          <div style={{ width: '60%', height: '100%', background: '#2563eb', borderRadius: 2, animation: 'lgBar 1.2s ease-in-out infinite alternate' }} />
        </div>
        <style>{`@keyframes lgBar { from { width: 20%; margin-left: 0; } to { width: 60%; margin-left: 40%; } }`}</style>
      </div>
    );
  }

  return (
    <Router>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={!user ? <Login /> : <Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={
          user
            ? (role === 'admin' ? <AdminDashboard /> : <GuardDashboard />)
            : <Navigate to="/login" replace />
        } />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
