import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import 'antd/dist/reset.css';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: '#1f6f5c',
          borderRadius: 8,
          fontFamily:
            '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif',
        },
      }}
    >
      <App />
    </ConfigProvider>
  </StrictMode>,
);

