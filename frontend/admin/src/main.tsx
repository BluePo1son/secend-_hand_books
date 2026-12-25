import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider, type ThemeConfig } from 'antd';
import 'antd/dist/reset.css';
import App from './App';
import './styles.css';

const adminTheme: ThemeConfig = {
  token: {
    colorPrimary: '#157a5d',
    colorInfo: '#157a5d',
    colorSuccess: '#1f8a63',
    colorWarning: '#b8802f',
    colorError: '#c2453b',
    colorTextBase: '#182a24',
    colorText: '#182a24',
    colorTextSecondary: '#5d6f68',
    colorTextTertiary: '#87958f',
    colorTextQuaternary: '#a7b2ad',
    colorBorder: '#dde3dd',
    colorBorderSecondary: '#eceeea',
    colorBgLayout: '#f4f5f2',
    colorBgContainer: '#ffffff',
    colorBgElevated: '#ffffff',
    colorFillAlter: '#f7f8f5',
    borderRadius: 10,
    borderRadiusLG: 14,
    borderRadiusSM: 8,
    controlHeight: 36,
    fontFamily:
      '"MiSans", "MiSans VF", "HarmonyOS Sans SC", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
    fontSize: 15,
    lineHeight: 1.68,
    boxShadow: '0 14px 38px -12px rgba(16, 35, 28, 0.22)',
    boxShadowSecondary: '0 14px 38px -12px rgba(16, 35, 28, 0.22)',
  },
  components: {
    Layout: {
      headerBg: '#ffffff',
      headerHeight: 68,
      headerPadding: '0 32px',
      siderBg: '#10211c',
      bodyBg: '#f4f5f2',
    },
    Menu: {
      itemBg: 'transparent',
      subMenuItemBg: 'transparent',
      itemColor: 'rgba(230, 240, 235, 0.72)',
      itemHoverColor: '#ffffff',
      itemHoverBg: 'rgba(255, 255, 255, 0.06)',
      itemSelectedColor: '#ecfff8',
      itemSelectedBg: 'rgba(64, 190, 147, 0.16)',
      itemActiveBg: 'rgba(64, 190, 147, 0.2)',
      itemHeight: 36,
      itemMarginInline: 0,
      itemMarginBlock: 1,
      itemBorderRadius: 9,
      groupTitleColor: 'rgba(255, 255, 255, 0.36)',
      groupTitleFontSize: 12,
      iconSize: 18,
      activeBarBorderWidth: 0,
    },
    Card: {
      headerBg: 'transparent',
      colorBorderSecondary: '#e6e9e4',
      paddingLG: 22,
    },
    Button: {
      fontWeight: 550,
      borderRadius: 9,
      controlHeight: 36,
      primaryShadow: '0 1px 2px rgba(15, 101, 76, 0.22), 0 10px 22px -14px rgba(15, 101, 76, 0.55)',
      defaultShadow: 'none',
      dangerShadow: 'none',
    },
    Table: {
      headerBg: '#f7f8f5',
      headerColor: '#62736c',
      headerSplitColor: 'transparent',
      borderColor: '#eef1ec',
      rowHoverBg: '#f7faf8',
      cellPaddingBlock: 14,
      cellPaddingInline: 16,
      cellPaddingBlockSM: 11,
      cellPaddingInlineSM: 14,
      footerBg: '#fbfcfa',
      footerColor: '#6c7b75',
    },
    Modal: {
      contentBg: '#ffffff',
      headerBg: '#ffffff',
      titleFontSize: 17,
      titleColor: '#182a24',
      borderRadiusLG: 16,
    },
    Input: {
      activeBorderColor: '#2b9a78',
      hoverBorderColor: '#86c7b3',
      activeShadow: '0 0 0 3px rgba(21, 122, 93, 0.12)',
      paddingBlock: 7,
      paddingInline: 12,
      borderRadius: 9,
    },
    InputNumber: {
      activeBorderColor: '#2b9a78',
      hoverBorderColor: '#86c7b3',
      activeShadow: '0 0 0 3px rgba(21, 122, 93, 0.12)',
      borderRadius: 9,
    },
    Select: {
      optionSelectedBg: '#eef6f2',
      optionSelectedColor: '#135f4a',
      optionActiveBg: '#f6f8f5',
      borderRadius: 9,
      controlHeight: 36,
    },
    Tag: {
      defaultBg: '#f3f5f2',
      defaultColor: '#4f625b',
      borderRadiusSM: 999,
      fontSizeSM: 13,
      paddingXS: 8,
      marginXS: 6,
    },
    Segmented: {
      trackBg: '#eef1ed',
      trackPadding: 3,
      itemColor: '#6b7a74',
      itemHoverColor: '#182a24',
      itemHoverBg: 'rgba(255, 255, 255, 0.55)',
      itemSelectedBg: '#ffffff',
      itemSelectedColor: '#182a24',
      borderRadius: 9,
      borderRadiusSM: 7,
    },
    Alert: {
      defaultPadding: '11px 15px',
      withDescriptionPadding: '14px 16px',
      borderRadiusLG: 10,
    },
    Typography: {
      titleMarginTop: 0,
      titleMarginBottom: 0,
      fontWeightStrong: 600,
    },
  },
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider theme={adminTheme}>
      <App />
    </ConfigProvider>
  </StrictMode>,
);
