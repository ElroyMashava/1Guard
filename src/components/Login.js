import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import { signInWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';

const CSS = `
.lg-root {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 1fr;
  background: #050c1a;
  position: relative;
  overflow: hidden;
}
/* Decorative background grid */
.lg-root::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(79,142,247,0.04) 1px, transparent 1px),
    linear-gradient(90deg, rgba(79,142,247,0.04) 1px, transparent 1px);
  background-size: 48px 48px;
  pointer-events: none;
}
.lg-root::after {
  content: '';
  position: absolute;
  top: -30%;
  left: -20%;
  width: 80%;
  height: 80%;
  background: radial-gradient(ellipse at center, rgba(37,99,235,0.12) 0%, transparent 65%);
  pointer-events: none;
}
.lg-center {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 24px 20px;
}
.lg-brand-row {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 40px;
}
.lg-logo {
  width: 48px;
  height: 48px;
  object-fit: contain;
  border-radius: 14px;
  background: rgba(255,255,255,0.06);
  padding: 6px;
  border: 1px solid rgba(255,255,255,0.1);
}
.lg-brand-text {
  color: #fff;
}
.lg-brand-name {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.6px;
  line-height: 1;
  color: #fff;
}
.lg-brand-tagline {
  font-size: 12px;
  color: rgba(255,255,255,0.4);
  font-weight: 500;
  margin-top: 3px;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}
.lg-card {
  background: rgba(255,255,255,0.04);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 20px;
  padding: 36px 32px;
  width: 100%;
  max-width: 400px;
  backdrop-filter: blur(20px);
}
.lg-card-title {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
  margin-bottom: 4px;
  letter-spacing: -0.4px;
}
.lg-card-sub {
  font-size: 13px;
  color: rgba(255,255,255,0.4);
  margin-bottom: 28px;
  font-weight: 400;
}
.lg-field {
  margin-bottom: 16px;
}
.lg-label {
  display: block;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: rgba(255,255,255,0.45);
  margin-bottom: 8px;
}
.lg-input {
  width: 100%;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 10px;
  padding: 13px 15px;
  font-size: 14px;
  color: #fff;
  outline: none;
  transition: all 0.15s;
  caret-color: #4f8ef7;
}
.lg-input::placeholder { color: rgba(255,255,255,0.2); }
.lg-input:focus {
  border-color: #4f8ef7;
  background: rgba(79,142,247,0.08);
  box-shadow: 0 0 0 3px rgba(79,142,247,0.15);
}
.lg-alert {
  border-radius: 10px;
  padding: 11px 14px;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 18px;
  line-height: 1.4;
}
.lg-alert-error { background: rgba(239,68,68,0.15); color: #fca5a5; border: 1px solid rgba(239,68,68,0.3); }
.lg-alert-success { background: rgba(34,197,94,0.12); color: #86efac; border: 1px solid rgba(34,197,94,0.25); }
.lg-btn {
  width: 100%;
  background: #2563eb;
  color: #fff;
  border: none;
  border-radius: 10px;
  padding: 14px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  margin-top: 8px;
  transition: all 0.15s;
  letter-spacing: 0.01em;
}
.lg-btn:hover { background: #1d4ed8; transform: translateY(-1px); box-shadow: 0 8px 24px rgba(37,99,235,0.35); }
.lg-btn:active { transform: scale(0.98); box-shadow: none; }
.lg-btn:disabled { opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none; }
.lg-forgot {
  display: block;
  text-align: center;
  margin-top: 16px;
  font-size: 13px;
  color: rgba(255,255,255,0.35);
  cursor: pointer;
  background: none;
  border: none;
  width: 100%;
  transition: color 0.15s;
}
.lg-forgot:hover { color: #4f8ef7; }
.lg-footer {
  margin-top: 32px;
  text-align: center;
  font-size: 11px;
  color: rgba(255,255,255,0.18);
  letter-spacing: 0.04em;
}
.lg-secure-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(79,142,247,0.1);
  border: 1px solid rgba(79,142,247,0.2);
  color: #93c5fd;
  border-radius: 20px;
  padding: 5px 12px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  margin-bottom: 16px;
}
.lg-secure-dot {
  width: 6px;
  height: 6px;
  background: #4f8ef7;
  border-radius: 50%;
  animation: pulse-ring 2s infinite;
}
@keyframes pulse-ring {
  0%,100% { opacity: 1; }
  50% { opacity: 0.4; }
}
@media (max-width: 480px) {
  .lg-card { padding: 28px 22px; }
}
`;

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage({ type: '', text: '' });
    try {
      await signInWithEmailAndPassword(auth, email, password);
      navigate('/dashboard');
    } catch {
      setMessage({ type: 'error', text: 'Incorrect email or password. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) { setMessage({ type: 'error', text: 'Enter your email address above first.' }); return; }
    try {
      await sendPasswordResetEmail(auth, email);
      setMessage({ type: 'success', text: 'Password reset link sent — check your email.' });
    } catch (error) {
      setMessage({ type: 'error', text: error.message });
    }
  };

  return (
    <>
      <style>{CSS}</style>
      <div className="lg-root">
        <div className="lg-center">
          <div className="lg-brand-row">
            <img src="/logo1.png" alt="OneGuard" className="lg-logo" />
            <div className="lg-brand-text">
              <div className="lg-brand-name">OneGuard</div>
              <div className="lg-brand-tagline">Security Operations Platform</div>
            </div>
          </div>

          <div className="lg-card">
            <div className="lg-card-title">Sign in</div>
            <div className="lg-card-sub">Access your operations dashboard</div>

            <div className="lg-secure-badge">
              <span className="lg-secure-dot" />
              Secure & Encrypted
            </div>

            {message.text && (
              <div className={`lg-alert ${message.type === 'error' ? 'lg-alert-error' : 'lg-alert-success'}`}>
                {message.text}
              </div>
            )}

            <form onSubmit={handleLogin}>
              <div className="lg-field">
                <label className="lg-label" htmlFor="lg-email">Email Address</label>
                <input
                  id="lg-email"
                  type="email"
                  className="lg-input"
                  placeholder="your@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <div className="lg-field">
                <label className="lg-label" htmlFor="lg-pass">Password</label>
                <input
                  id="lg-pass"
                  type="password"
                  className="lg-input"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>
              <button type="submit" className="lg-btn" disabled={loading}>
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>

            <button className="lg-forgot" onClick={handleForgotPassword}>
              Forgot password?
            </button>
          </div>

          <div className="lg-footer">Smart &nbsp;·&nbsp; Secure &nbsp;·&nbsp; Reliable&nbsp;·&nbsp; </div>
        </div>
      </div>
    </>
  );
}
