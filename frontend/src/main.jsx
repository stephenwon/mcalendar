import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css'; // 컴포넌트의 CSS가 공통 클래스를 덮어쓰도록 App보다 먼저 불러온다
import { App } from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
