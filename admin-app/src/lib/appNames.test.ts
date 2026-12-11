import { describe, expect, it } from 'vitest';
import { activeAppLine, friendlyAppName, idleMinutes, matchesComputerQuery, shortTitle } from './appNames';

describe('friendlyAppName', () => {
  it('bảng tên thân thiện (không phân biệt hoa thường)', () => {
    expect(friendlyAppName('Code.exe')).toBe('VS Code');
    expect(friendlyAppName('chrome.exe')).toBe('Chrome');
    expect(friendlyAppName('msedge.exe')).toBe('Edge');
    expect(friendlyAppName('devenv.exe')).toBe('Visual Studio');
    expect(friendlyAppName('idea64.exe')).toBe('IntelliJ IDEA');
    expect(friendlyAppName('pycharm64.exe')).toBe('PyCharm');
    expect(friendlyAppName('Zalo.exe')).toBe('Zalo');
    expect(friendlyAppName('WINWORD.EXE')).toBe('Word');
    expect(friendlyAppName('POWERPNT.EXE')).toBe('PowerPoint');
    expect(friendlyAppName('EXCEL.EXE')).toBe('Excel');
    expect(friendlyAppName('explorer.exe')).toBe('File Explorer');
  });
  it('còn lại bỏ .exe, bỏ đường dẫn; rỗng → Không rõ', () => {
    expect(friendlyAppName('Unity.exe')).toBe('Unity');
    expect(friendlyAppName('C:\\Tools\\MyApp.EXE')).toBe('MyApp');
    expect(friendlyAppName('java')).toBe('java');
    expect(friendlyAppName('')).toBe('Không rõ');
    expect(friendlyAppName(null)).toBe('Không rõ');
  });
});

describe('shortTitle / activeAppLine', () => {
  it('bỏ hậu tố tên ứng dụng, cắt dài', () => {
    expect(shortTitle('main.cpp - lab01 - Visual Studio Code')).toBe('main.cpp - lab01');
    expect(shortTitle('Google - Personal - Microsoft\u200b Edge')).toBe('Google - Personal');
    expect(shortTitle('a'.repeat(50), 10)).toBe('aaaaaaaaa…');
    expect(shortTitle(null)).toBe('');
  });
  it('dòng ▶ ứng dụng · tiêu đề', () => {
    expect(activeAppLine({ process: 'Code.exe', title: 'main.cpp - Visual Studio Code' })).toBe('VS Code · main.cpp');
    expect(activeAppLine({ process: 'Zalo.exe', title: 'Zalo' })).toBe('Zalo');
    expect(activeAppLine({ process: 'Unity.exe', title: null })).toBe('Unity');
    expect(activeAppLine(null)).toBeNull();
  });
});

describe('matchesComputerQuery', () => {
  const c = { computerName: 'LAB01-PC12', ipAddress: '10.0.0.12', activeApp: { process: 'Code.exe', title: 'bai1.cpp - Visual Studio Code' } };
  it('khớp tên máy, IP, tên ứng dụng thân thiện / tiến trình, tiêu đề', () => {
    expect(matchesComputerQuery(c, 'pc12')).toBe(true);
    expect(matchesComputerQuery(c, '10.0.0.1')).toBe(true);
    expect(matchesComputerQuery(c, 'vs code')).toBe(true);
    expect(matchesComputerQuery(c, 'code.exe')).toBe(true);
    expect(matchesComputerQuery(c, 'BAI1')).toBe(true);
    expect(matchesComputerQuery(c, 'zalo')).toBe(false);
    expect(matchesComputerQuery({ ...c, activeApp: null }, 'vs code')).toBe(false);
    expect(matchesComputerQuery(c, '  ')).toBe(true);
    // v1.19: bỏ dấu tiếng Việt
    expect(matchesComputerQuery({ ...c, activeApp: { process: 'browser.exe', title: 'Bài tập tuần 3' } }, 'coc coc')).toBe(true);
    expect(matchesComputerQuery({ ...c, activeApp: { process: 'winword.exe', title: 'Bài tập tuần 3' } }, 'bai tap')).toBe(true);
  });
});

describe('idleMinutes', () => {
  it('≥ 5 phút mới hiện, máy ngoại tuyến không tính', () => {
    expect(idleMinutes({ status: 'ONLINE', idleSeconds: 299 })).toBeNull();
    expect(idleMinutes({ status: 'ONLINE', idleSeconds: 300 })).toBe(5);
    expect(idleMinutes({ status: 'LOCKED', idleSeconds: 754 })).toBe(12);
    expect(idleMinutes({ status: 'OFFLINE', idleSeconds: 900 })).toBeNull();
    expect(idleMinutes({ status: 'ONLINE', idleSeconds: null })).toBeNull();
    expect(idleMinutes({ status: 'ONLINE' })).toBeNull();
  });
});
