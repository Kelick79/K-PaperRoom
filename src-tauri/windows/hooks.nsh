; 설치 파일에 붙는 추가 작업: 탐색기 우클릭 메뉴 "Paper Room으로 이 폴더 열기"
; - 폴더 위에서 우클릭(Directory\shell)과 폴더 안 빈 곳에서 우클릭(Directory\Background\shell) 둘 다
; - 현재 사용자 영역(HKCU)에 쓰므로 관리자 권한이 필요 없다.
; - 예전 이름(MD Viewer)으로 남은 메뉴가 있으면 지운다. 제거할 때 함께 지운다.
; - 메뉴 글자는 설치 언어($LANGUAGE, Windows 언어 ID)를 따른다. 지원하지 않는 언어면 영어.

!macro PAPERROOM_MENU_LABEL
  StrCpy $R9 "Open this folder in Paper Room"
  ${If} $LANGUAGE == 1042
    StrCpy $R9 "Paper Room으로 이 폴더 열기"
  ${ElseIf} $LANGUAGE == 1041
    StrCpy $R9 "Paper Room でこのフォルダーを開く"
  ${ElseIf} $LANGUAGE == 2052
    StrCpy $R9 "用 Paper Room 打开此文件夹"
  ${ElseIf} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    StrCpy $R9 "Abrir esta carpeta en Paper Room"
  ${ElseIf} $LANGUAGE == 1031
    StrCpy $R9 "Diesen Ordner in Paper Room öffnen"
  ${ElseIf} $LANGUAGE == 1036
    StrCpy $R9 "Ouvrir ce dossier dans Paper Room"
  ${ElseIf} $LANGUAGE == 1046
    StrCpy $R9 "Abrir esta pasta no Paper Room"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\MDViewer"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\MDViewer"
  !insertmacro PAPERROOM_MENU_LABEL
  WriteRegStr HKCU "Software\Classes\Directory\shell\PaperRoom" "" "$R9"
  WriteRegStr HKCU "Software\Classes\Directory\shell\PaperRoom" "Icon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\PaperRoom\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\PaperRoom" "" "$R9"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\PaperRoom" "Icon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\PaperRoom\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%V"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\PaperRoom"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\PaperRoom"
!macroend

; .md 연결을 원래대로 되돌린 뒤 남는 작은 흔적까지 지운다. (실제 제거 시험에서 확인한 잔여물)
; 업데이트 설치 중(예전 버전을 지우는 단계)이면 새 버전이 바로 다시 쓰므로 그대로 둔다.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Classes\.md" "Paper Room Markdown_backup"
  DeleteRegValue HKCU "Software\Classes\.markdown" "Paper Room Markdown_backup"
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "Software\Kelick\Paper Room"
    DeleteRegKey /ifempty HKCU "Software\Kelick"
  ${EndIf}
!macroend