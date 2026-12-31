import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './style.css';

class StartupErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Quiz TV render error:', error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return <main style={{minHeight:'100vh',padding:'24px',background:'#111827',color:'#fff',fontFamily:'Arial,sans-serif',overflowWrap:'anywhere'}}>
        <h1>Не удалось запустить викторину</h1>
        <p>Ошибка интерфейса. Этот текст поможет исправить её.</p>
        <pre style={{whiteSpace:'pre-wrap',fontSize:'13px',color:'#ffb4b4'}}>{this.state.error.message}{'\n'}{this.state.error.stack}</pre>
      </main>;
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><StartupErrorBoundary><App /></StartupErrorBoundary></React.StrictMode>
);
