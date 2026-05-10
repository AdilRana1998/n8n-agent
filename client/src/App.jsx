import { useEffect, useState } from 'react';
import Login from './components/Login.jsx';
import Chat from './components/Chat.jsx';
import { getToken, getUser, clearSession } from './api.js';

export default function App() {
  const [user, setUser] = useState(getUser());
  const [token, setToken] = useState(getToken());

  useEffect(() => {
    if (!token) setUser(null);
  }, [token]);

  function handleAuthed({ user, token }) {
    setUser(user);
    setToken(token);
  }

  function handleLogout() {
    clearSession();
    setUser(null);
    setToken(null);
  }

  if (!user || !token) {
    return <Login onAuthed={handleAuthed} />;
  }

  return <Chat user={user} onLogout={handleLogout} />;
}
