import { Icon } from '../../../components/Icon';
import { useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { applyStoredAppearance } from '../../../utils/appearance';
import './Login.css';

interface Session {
  accessToken?: string;
  user?: { id?: string; themeMode?: unknown; accentColor?: unknown; [key: string]: unknown };
  requiresMfa?: boolean;
  challengeToken?: string;
}

interface Props {
  link: (path: string) => string;
  afterSignIn: () => void;
}

function describe(error: unknown) {
  const message = isAxiosError<{ message?: string | string[] }>(error) ? error.response?.data?.message : undefined;
  return (Array.isArray(message) ? message.join(', ') : message) ||
    (error instanceof Error ? error.message : 'Unable to sign in.');
}

export function Login({ link, afterSignIn }: Props) {
  const [email, setEmail] = useState(() => localStorage.getItem('rememberedEmail') ?? '');
  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem('rememberedEmail')));
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaCodeInvalid, setMfaCodeInvalid] = useState(false);
  const mfaCodeInput = useRef<HTMLInputElement>(null);
  const loginEmailInput = useRef<HTMLInputElement>(null);
  const focusAfterMfaCancellation = useRef(false);
  const busy = useRef(false);
  const currentYear = new Date().getFullYear();

  useLayoutEffect(() => {
    if (mfaChallenge) {
      mfaCodeInput.current?.focus();
      return;
    }
    if (!focusAfterMfaCancellation.current) return;
    focusAfterMfaCancellation.current = false;
    loginEmailInput.current?.focus();
  }, [mfaChallenge]);

  async function signIn(endpoint: string, body: object) {
    if (busy.current) return;
    busy.current = true;
    setIsLoading(true);
    setError('');
    setMfaCodeInvalid(false);
    try {
      const response = await api.post<{ data: Session }>(endpoint, body);
      const payload = response.data?.data;
      if (endpoint === '/auth/login' && payload?.requiresMfa && payload.challengeToken) {
        setMfaChallenge(payload.challengeToken);
        setMfaCode('');
        setPassword('');
        return;
      }
      if (!payload?.accessToken || !payload.user) throw new Error('Unexpected authentication response');
      localStorage.setItem('access_token', payload.accessToken);
      const user = { ...payload.user, lastLogin: new Date().toISOString() };
      localStorage.setItem('user', JSON.stringify(user));
      applyStoredAppearance(user);
      if (rememberMe) localStorage.setItem('rememberedEmail', email.trim());
      else localStorage.removeItem('rememberedEmail');
      afterSignIn();
    } catch (failure) {
      const message = describe(failure);
      setError(message);
      if (endpoint === '/auth/mfa/complete' && message === 'Authenticator or recovery code incorrect') {
        setMfaCodeInvalid(true);
        mfaCodeInput.current?.focus();
      }
    } finally {
      busy.current = false;
      setIsLoading(false);
    }
  }

  function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (import.meta.env.VITE_USE_LIVE_API !== 'true') {
      setError('API login is not configured. Set VITE_USE_LIVE_API=true.');
      return;
    }
    void signIn('/auth/login', { email: email.trim(), password });
  }

  function completeMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void signIn('/auth/mfa/complete', { challengeToken: mfaChallenge, code: mfaCode.trim() });
  }

  function cancelMfa() {
    focusAfterMfaCancellation.current = true;
    setMfaChallenge('');
    setMfaCode('');
    setMfaCodeInvalid(false);
    setPassword('');
    setError('');
  }

  return (
    <div className="login-screen">
  <main className="auth-page login-content">
    <div className="auth-layout">
      <aside className="auth-story" aria-label="PMO Portal workspace introduction">
        <div className="story-brand">
          <span className="story-logo">P</span>
          <span>PMO Portal</span>
          <span className="story-version">WORKSPACE</span>
        </div>
        <div className="story-main">
          <div className="story-kicker"><span className="story-dot"></span> CONNECTED OPERATIONS</div>
          <p className="auth-story-title">Clarity across every project.</p>
          <p className="story-intro">A single workspace for delivery, governance, people and portfolio intelligence.</p>
          <div className="workspace-preview" aria-label="Illustrative portfolio dashboard preview">
            <div className="preview-header">
              <div><small>PORTFOLIO SNAPSHOT</small><strong>Overview</strong></div>
              <Icon name="dashboard" className="preview-icon" />
            </div>
            <div className="preview-metrics">
              <div><Icon name="folder_open" className="mini-icon" /><strong>24</strong><small>Projects</small></div>
              <div><Icon name="verified_user" className="mini-icon" /><strong>92%</strong><small>On track</small></div>
              <div><Icon name="task_alt" className="mini-icon" /><strong>18</strong><small>Completed</small></div>
            </div>
            <div className="preview-trend">
              <div className="trend-label"><span>Delivery momentum</span><span className="trend-pill">Illustrative</span></div>
              <div className="trend-bars" aria-hidden="true"><i style={{ '--bar': '38%' } as CSSProperties}></i><i style={{ '--bar': '53%' } as CSSProperties}></i><i style={{ '--bar': '47%' } as CSSProperties}></i><i style={{ '--bar': '66%' } as CSSProperties}></i><i style={{ '--bar': '61%' } as CSSProperties}></i><i style={{ '--bar': '78%' } as CSSProperties}></i><i style={{ '--bar': '86%' } as CSSProperties}></i><i style={{ '--bar': '74%' } as CSSProperties}></i><i style={{ '--bar': '93%' } as CSSProperties}></i></div>
            </div>
          </div>
        </div>
        <div className="story-footer"><Icon name="lock" /> Protected by organization access controls</div>
      </aside>

      <section className="auth-form-card" aria-labelledby="login-heading">
        <div className="mobile-brand"><span className="story-logo">P</span><strong>PMO Portal</strong></div>
        <div className="form-heading">
          <p className="auth-eyebrow">PMO PORTAL / ACCOUNT ACCESS</p>
          <h1 id="login-heading">{mfaChallenge ? 'Secure verification' : 'Welcome back'}</h1>
          <p className="auth-intro">{mfaChallenge ? 'Complete your second security step to access the workspace.' : 'Sign in to continue to your connected workspace.'}</p>
        </div>

        {error && <p id="login-error" className="auth-alert" role="alert">{error}</p>}

        {!mfaChallenge ? <form className="auth-form" onSubmit={handleLogin} aria-busy={isLoading} aria-describedby={error ? 'login-error' : undefined}>
          <label htmlFor="login-email">Work email address</label>
          <div className="input-wrap">
            <Icon name="mail" />
            <input id="login-email" ref={loginEmailInput} value={email} onChange={event => setEmail(event.target.value)} type="email" autoComplete="username"
              placeholder="name@company.com" required />
          </div>

          <div className="password-row">
            <label htmlFor="login-password">Password</label>
            <a href={link("/forgot-password")}>Forgot password?</a>
          </div>
          <div className="input-wrap">
            <Icon name="lock_outline" />
            <input id="login-password" value={password} onChange={event => setPassword(event.target.value)} type={showPassword ? 'text' : 'password'}
              autoComplete="current-password" placeholder="••••••••" required />
            <button className="password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(!showPassword)}>
              <Icon name={showPassword ? 'visibility_off' : 'visibility'} selected={showPassword} />
            </button>
          </div>

          <label className="remember-label"><input checked={rememberMe} onChange={event => setRememberMe(event.target.checked)} type="checkbox" /> Remember my email</label>

          <button type="submit" className="auth-primary" disabled={isLoading}>
            <span>{isLoading ? 'Signing in…' : 'Sign In'}</span>
            <Icon name={isLoading ? 'hourglass_empty' : 'arrow_forward'} />
          </button>
        </form> : <form className="auth-form" onSubmit={completeMfa} aria-busy={isLoading} aria-describedby={error ? 'login-error' : undefined}>
          <label htmlFor="mfa-login-code">Authenticator or recovery code</label>
          <div className="input-wrap">
            <Icon name="shield_lock" />
            <input id="mfa-login-code" ref={mfaCodeInput} aria-invalid={mfaCodeInvalid || undefined} aria-describedby={mfaCodeInvalid ? "login-error" : undefined} value={mfaCode} onChange={event => { setMfaCode(event.target.value); if (mfaCodeInvalid) { setMfaCodeInvalid(false); setError(''); } }} autoComplete="one-time-code"
              placeholder="6-digit code or recovery code" required maxLength={32} />
          </div>
          <p className="auth-tip">Use your authenticator app or an unused recovery code.</p>
          <button type="submit" className="auth-primary" disabled={isLoading || !mfaCode}>
            <span>{isLoading ? 'Verifying…' : 'Verify and sign in'}</span>
            <Icon name="arrow_forward" />
          </button>
          <button type="button" className="pmo-control quiet" disabled={isLoading} onClick={cancelMfa}>Use another account</button>
        </form>}

        <div className="auth-divider"><span>NEW TO PMO PORTAL?</span></div>
        <p className="auth-linkline">Need workspace access? <a href={link("/signup")}>Create an account</a></p>
        <p className="verify-link"><a href={link("/resend-verification")}>Resend verification email</a></p>
        <div className="security-footer"><Icon name="verified_user" /> Secure sign-in · Organization governed access</div>
      </section>
    </div>
    <footer className="page-footer">© {currentYear} PMO Portal · One connected workspace</footer>
  </main>
    </div>
  );
}
