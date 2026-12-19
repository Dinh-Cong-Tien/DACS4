; =====================================================================
; Hybrid LabMaster - FILE CAI CHO SINH VIEN (v1.22)
; Cai LabAgent "che do ung dung" (AppMode) cho nguoi dung hien tai – KHONG can quyen Administrator:
;  - chep LabAgent.exe + appsettings.json vao %LOCALAPPDATA%\Programs\HybridLabMaster
;  - hoi dia chi may chu (de trong = tu tim trong mang LAN) va ma phong
;  - tao bieu tuong "LabMaster Sinh vien" tren Desktop + Start Menu, bam vao la ket noi
;  - KHONG tu chay khi bat may (may phong lab dung release\Agent\install_agent.bat)
; Build: makensis /DAGENT_EXE=<duong dan LabAgent.exe> /DOUTFILE=<file setup> scripts\student_installer.nsi
; =====================================================================
Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef AGENT_EXE
  !error "Thieu /DAGENT_EXE=<duong dan LabAgent.exe>"
!endif
!ifndef OUTFILE
  !define OUTFILE "HybridLabMaster-SinhVien-Setup.exe"
!endif

!define APPNAME "LabMaster Sinh viên"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HybridLabMasterStudent"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\HybridLabMaster"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Hybrid LabMaster"

Var ServerBox
Var RoomBox
Var ServerHost
Var RoomId

!define MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
!define MUI_UNICON "${NSISDIR}\Contrib\Graphics\Icons\modern-uninstall.ico"
!define MUI_WELCOMEPAGE_TITLE "Cài đặt LabMaster Sinh viên"
!define MUI_WELCOMEPAGE_TEXT "Chương trình giúp giảng viên quản lý máy của bạn trong giờ học (xem màn hình, khóa máy, làm bài kiểm tra, nhận bài tập).$\r$\n$\r$\nKhông cần quyền quản trị. Muốn tắt: chuột phải biểu tượng ở khay hệ thống → Thoát.$\r$\n$\r$\nBấm Tiếp để tiếp tục."
!define MUI_FINISHPAGE_RUN "$INSTDIR\LabAgent.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Mở LabMaster Sinh viên ngay"

!insertmacro MUI_PAGE_WELCOME
Page custom ServerPageCreate ServerPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"

Function .onInit
  StrCpy $ServerHost ""
  StrCpy $RoomId "1"
FunctionEnd

Function ServerPageCreate
  !insertmacro MUI_HEADER_TEXT "Kết nối máy chủ" "Máy chủ của giảng viên và phòng máy của bạn"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 36u "Địa chỉ máy chủ:$\r$\n• Cùng mạng LAN / wifi với máy chủ: ĐỂ TRỐNG (tự tìm).$\r$\n• Khác mạng (qua Tailscale): nhập IP 100.x.x.x giảng viên đưa."
  Pop $0
  ${NSD_CreateText} 0 40u 60% 12u "$ServerHost"
  Pop $ServerBox
  ${NSD_CreateLabel} 0 62u 100% 12u "Mã phòng máy (giảng viên cho biết, mặc định 1):"
  Pop $0
  ${NSD_CreateNumber} 0 76u 20% 12u "$RoomId"
  Pop $RoomBox
  nsDialogs::Show
FunctionEnd

Function ServerPageLeave
  ${NSD_GetText} $ServerBox $ServerHost
  ${NSD_GetText} $RoomBox $RoomId
  ${If} $RoomId == ""
  ${OrIf} $RoomId == "0"
    MessageBox MB_ICONEXCLAMATION "Mã phòng máy phải là số lớn hơn 0."
    Abort
  ${EndIf}
FunctionEnd

; Bỏ khoảng trắng đầu / cuối
Function Trim
  Exch $R0
  Push $R1
  loopL:
    StrCpy $R1 $R0 1
    StrCmp $R1 " " 0 +3
    StrCpy $R0 $R0 "" 1
    Goto loopL
  loopR:
    StrCpy $R1 $R0 1 -1
    StrCmp $R1 " " 0 +3
    StrCpy $R0 $R0 -1
    Goto loopR
  Pop $R1
  Exch $R0
FunctionEnd

Section "Install"
  ; đang chạy bản cũ → tắt để chép đè
  nsExec::Exec 'taskkill /IM LabAgent.exe /F'
  Pop $0
  Sleep 1500

  SetOutPath "$INSTDIR"
  File "/oname=LabAgent.exe" "${AGENT_EXE}"

  Push $ServerHost
  Call Trim
  Pop $ServerHost
  ${If} $ServerHost == ""
    StrCpy $ServerHost "auto"
  ${EndIf}

  FileOpen $0 "$INSTDIR\appsettings.json" w
  FileWrite $0 '{$\r$\n'
  FileWrite $0 '  "ServerHost": "$ServerHost",$\r$\n'
  FileWrite $0 '  "ServerPort": 8888,$\r$\n'
  FileWrite $0 '  "SecretToken": "VKU_DACS4_LABMASTER_SECRET_2026",$\r$\n'
  FileWrite $0 '  "RoomId": $RoomId,$\r$\n'
  FileWrite $0 '  "MulticastGroup": "239.255.42.99",$\r$\n'
  FileWrite $0 '  "MulticastPort": 5005,$\r$\n'
  FileWrite $0 '  "DiscoveryPort": 8889,$\r$\n'
  FileWrite $0 '  "AppMode": true$\r$\n'
  FileWrite $0 '}$\r$\n'
  FileClose $0

  ; biểu tượng cũ của install_agent_app.bat
  Delete "$DESKTOP\Hybrid LabMaster.lnk"
  Delete "$SMPROGRAMS\Hybrid LabMaster.lnk"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\LabAgent.exe" "" "$INSTDIR\LabAgent.exe" 0
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\LabAgent.exe" "" "$INSTDIR\LabAgent.exe" 0

  WriteUninstaller "$INSTDIR\GoCaiDat.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Hybrid LabMaster"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\LabAgent.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\GoCaiDat.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM LabAgent.exe /F'
  Pop $0
  Sleep 1500
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$INSTDIR\LabAgent.exe"
  Delete "$INSTDIR\appsettings.json"
  Delete "$INSTDIR\GoCaiDat.exe"
  RMDir /r "$INSTDIR\logs"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
SectionEnd
