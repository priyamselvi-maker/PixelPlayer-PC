; PixelPlayer PC — NSIS Custom Installer Hooks
; Automatically creates a crisp Desktop shortcut on install and preserves %APPDATA%\PixelPlayer across upgrades!

!macro NSIS_HOOK_PREINSTALL
  nsExec::Exec 'taskkill /IM PixelPlayer.exe /F /T'
  nsExec::Exec 'taskkill /IM pixelplayer-pc.exe /F /T'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} ${FileExists} "$INSTDIR\PixelPlayer.exe"
    CreateShortCut "$DESKTOP\PixelPlayer.lnk" "$INSTDIR\PixelPlayer.exe" "" "$INSTDIR\PixelPlayer.exe" 0
    CreateDirectory "$SMPROGRAMS\PixelPlayer"
    CreateShortCut "$SMPROGRAMS\PixelPlayer\PixelPlayer.lnk" "$INSTDIR\PixelPlayer.exe" "" "$INSTDIR\PixelPlayer.exe" 0
  ${ElseIf} ${FileExists} "$INSTDIR\pixelplayer-pc.exe"
    CreateShortCut "$DESKTOP\PixelPlayer.lnk" "$INSTDIR\pixelplayer-pc.exe" "" "$INSTDIR\pixelplayer-pc.exe" 0
    CreateDirectory "$SMPROGRAMS\PixelPlayer"
    CreateShortCut "$SMPROGRAMS\PixelPlayer\PixelPlayer.lnk" "$INSTDIR\pixelplayer-pc.exe" "" "$INSTDIR\pixelplayer-pc.exe" 0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$DESKTOP\PixelPlayer.lnk"
  Delete "$SMPROGRAMS\PixelPlayer\PixelPlayer.lnk"
  RMDir "$SMPROGRAMS\PixelPlayer"
!macroend
