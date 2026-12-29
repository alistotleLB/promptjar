; PromptJar branded installer. Picked up automatically by electron-builder (build/installer.nsh).
; The art (build/installerSidebar.bmp, uninstallerSidebar.bmp, installerHeader.bmp) is also picked up by name.
; Inserted before installer.nsi runs, so defines here win over the template.

!ifndef MUI_BGCOLOR
  !define MUI_BGCOLOR "FFF6EE"
!endif
!ifndef MUI_TEXTCOLOR
  !define MUI_TEXTCOLOR "1F2230"
!endif

; Always install for the current user: no "for me / all users" page.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; "Restart to update": show that PromptJar is being updated (see installing.nsh)
!ifndef BUILD_UNINSTALLER
  !include "LogicLib.nsh"
  !include "WordFunc.nsh"
  !include "${BUILD_RESOURCES_DIR}\installing.nsh"
!endif
!macro customInit
  ${If} ${Silent}
  ${AndIf} ${isUpdated}
  ${AndIf} ${isForceRun}
    Call ShowInstalling
  ${EndIf}
!macroend

; The template shows no welcome page unless this macro exists.
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to PromptJar"
  !define MUI_WELCOMEPAGE_TEXT "PromptJar keeps your prompts, GitHub repos and websites in colored jars, so you can find them fast.$\r$\n$\r$\nIt only takes a moment. You don't need to close any other programs."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Remove PromptJar"
  !define MUI_WELCOMEPAGE_TEXT "This removes PromptJar from your computer.$\r$\n$\r$\nYour saved jars stay on this PC unless you delete them yourself."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

; Replaces the template's finish page, so StartApp is copied from assistedInstaller.nsh.
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE "PromptJar is ready"
  !define MUI_FINISHPAGE_TEXT "PromptJar is installed. Start filling your first jar."
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_RUN_TEXT "Open PromptJar"
  !insertmacro MUI_PAGE_FINISH
!macroend
