; The "Updating PromptJar" window. "Restart to update" runs this installer silently (--updated --force-run /S), so without it
; nothing is on screen for up to a minute. It stays until the new PromptJar shows its own window, and goes with the
; installer in any case. After "Later" (no --force-run) the user has closed PromptJar: nothing is shown.
; Drawn by the Banner plugin (it has its own thread, so it stays alive while files are copied), covered by one picture:
; build/installing-<light|dark>-<percent>.bmp, made by `npm run installer-art`.

Var InstallingWindow

!macro installingPicture THEME SCALE
  File "/oname=$PLUGINSDIR\installing.bmp" "${BUILD_RESOURCES_DIR}\installing-${THEME}-${SCALE}.bmp"
!macroend

; $1 = "dark" or "light": what was chosen in PromptJar, else what Windows uses
Function InstallingTheme
  Push $2
  Push $3
  StrCpy $1 ""
  ClearErrors
  FileOpen $2 "$APPDATA\${PRODUCT_NAME}\promptjar-settings.json" r
  ${IfNot} ${Errors}
    FileRead $2 $3
    FileClose $2
    ${WordFind} $3 '"theme":"dark"' "*" $2
    ${If} $2 == "1"
      StrCpy $1 "dark"
    ${EndIf}
    ${WordFind} $3 '"theme":"light"' "*" $2
    ${If} $2 == "1"
      StrCpy $1 "light"
    ${EndIf}
  ${EndIf}
  ${If} $1 == ""
    ReadRegDWORD $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
    ${If} $2 == "0"
      StrCpy $1 "dark"
    ${Else}
      StrCpy $1 "light"
    ${EndIf}
  ${EndIf}
  ClearErrors
  Pop $3
  Pop $2
FunctionEnd

!macro installingSize THEME
  ${If} $3 >= 180
    !insertmacro installingPicture ${THEME} 200
  ${ElseIf} $3 >= 156
    !insertmacro installingPicture ${THEME} 175
  ${ElseIf} $3 >= 132
    !insertmacro installingPicture ${THEME} 150
  ${ElseIf} $3 >= 108
    !insertmacro installingPicture ${THEME} 125
  ${Else}
    !insertmacro installingPicture ${THEME} 100
  ${EndIf}
!macroend

Function ShowInstalling
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  InitPluginsDir
  System::Call 'user32::SetProcessDPIAware()'
  System::Call 'user32::GetDC(p 0) p.r2'
  System::Call 'gdi32::GetDeviceCaps(p r2, i 88) i.r3' ; 96 = 100%
  System::Call 'user32::ReleaseDC(p 0, p r2)'
  Call InstallingTheme
  ${If} $1 == "dark"
    !insertmacro installingSize dark
  ${Else}
    !insertmacro installingSize light
  ${EndIf}
  ; width and height from the picture itself (BITMAP: type, width, height, ...); no picture: no window
  StrCpy $4 0
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\installing.bmp", i 0, i 0, i 0, i 0x10) p.r6'
  ${If} $6 <> 0
    System::Call '*(i, i, i, i, i, p) p.r7'
    System::Call 'gdi32::GetObject(p r6, i 24, p r7)'
    System::Call '*$7(i, i.r4, i.r5)'
    System::Free $7
  ${EndIf}
  ${If} $4 > 0
    Call InstallingWindowOpen
  ${EndIf}
  ClearErrors
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; $6 = picture, $4 x $5 = its size; uses $0 to $8, ShowInstalling saves them
Function InstallingWindowOpen
  !ifdef TEST_BEHIND
    System::Call 'user32::LockSetForegroundWindow(i 1)'
  !endif
  Banner::show /NOUNLOAD " "
  Banner::getWindow /NOUNLOAD
  Pop $InstallingWindow
  ${If} $InstallingWindow <> 0
    System::Call 'user32::SetWindowText(p $InstallingWindow, t "Updating ${PRODUCT_NAME}")'
    System::Call 'user32::SetWindowLong(p $InstallingWindow, i -16, i 0x92000000)' ; no title bar or border
    System::Call 'user32::SetWindowLong(p $InstallingWindow, i -20, i 0x40000)' ; no rim, but a taskbar button
    System::Call 'dwmapi::DwmSetWindowAttribute(p $InstallingWindow, i 33, *i 2, i 4)' ; round corners (Windows 11)
    System::Call 'kernel32::GetModuleHandle(p 0) p.r2'
    System::Call 'user32::LoadIcon(p r2, p 103) p.r2'
    SendMessage $InstallingWindow 0x80 1 $2
    ; hide the plugin's own icon and "Please wait" line; the picture covers the whole window
    StrCpy $0 0
    ${Do}
      FindWindow $0 "" "" $InstallingWindow $0
      ${If} $0 = 0
        ${Break}
      ${EndIf}
      ShowWindow $0 0
    ${Loop}
    GetDlgItem $0 $InstallingWindow 1030
    System::Call 'user32::SetWindowLong(p r0, i -16, i 0x5000000E)'
    SendMessage $0 0x172 0 $6
    System::Call 'user32::MoveWindow(p r0, i 0, i 0, i r4, i r5, i 1)'
    ShowWindow $0 8
    ; in the middle of the screen with the mouse: "Restart to update" was just clicked there
    System::Call 'user32::GetCursorPos(*l .r2)'
    System::Call 'user32::MonitorFromPoint(l r2, i 2) p.r3'
    System::Call '*(i 40, i, i, i, i, i, i, i, i, i) p.r7'
    System::Call 'user32::GetMonitorInfo(p r3, p r7) i.r8'
    ${If} $8 <> 0
      System::Call '*$7(i, i, i, i, i, i.r0, i.r1, i.r2, i.r3)'
    ${Else}
      StrCpy $0 0
      StrCpy $1 0
      System::Call 'user32::GetSystemMetrics(i 0) i.r2'
      System::Call 'user32::GetSystemMetrics(i 1) i.r3'
    ${EndIf}
    System::Free $7
    IntOp $2 $2 + $0
    IntOp $2 $2 - $4
    IntOp $2 $2 / 2
    IntOp $3 $3 + $1
    IntOp $3 $3 - $5
    IntOp $3 $3 / 2
    !ifdef TEST_BEHIND
      System::Call 'user32::SetWindowPos(p $InstallingWindow, p 1, i r2, i r3, i r4, i r5, i 0x70)'
    !else
      System::Call 'user32::SetWindowPos(p $InstallingWindow, p 0, i r2, i r3, i r4, i r5, i 0x70)'
    !endif
    System::Call 'user32::InvalidateRect(p $InstallingWindow, p 0, i 1)'
  ${EndIf}
FunctionEnd

; the new PromptJar was started: stay until its window is there (30 s at most)
Function .onInstSuccess
  ${If} $InstallingWindow <> 0
    Push $0
    Push $1
    Push $2
    StrCpy $2 0
    ${If} $0 == "error" ; what the template's StartApp leaves: PromptJar could not be started, don't wait for it
      StrCpy $2 150
    ${EndIf}
    ${DoWhile} $2 < 150
      FindWindow $0 "Chrome_WidgetWin_1" "${PRODUCT_NAME}"
      ${If} $0 <> 0
        System::Call 'user32::IsWindowVisible(p r0) i.r1'
        ${If} $1 <> 0
          ${Break}
        ${EndIf}
      ${EndIf}
      Sleep 200
      IntOp $2 $2 + 1
    ${Loop}
    Banner::destroy
    Pop $2
    Pop $1
    Pop $0
  ${EndIf}
FunctionEnd
