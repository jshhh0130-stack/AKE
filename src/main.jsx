import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './design.css';
import './quote.css';
import './merge.css';

createRoot(document.getElementById('root')).render(<App />);

// 홈 화면에 설치한 앱처럼 동작. 이미 워커가 있으면 새 배포가 켜지는 즉시 한 번 새로고침한다.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    const had = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had || reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
  });
}
