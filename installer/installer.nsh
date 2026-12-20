; Added to the installer: tells Windows this is a web browser, so it can be picked as the default one and offered for
; web links and page files. SHCTX is this person's part of the registry, or everyone's, as chosen while installing.
!macro customInstall
  WriteRegStr SHCTX "Software\Classes\JamesBrowser.Page" "" "James web page"
  WriteRegStr SHCTX "Software\Classes\JamesBrowser.Page\DefaultIcon" "" "$INSTDIR\James.exe,0"
  WriteRegStr SHCTX "Software\Classes\JamesBrowser.Page\shell\open\command" "" '"$INSTDIR\James.exe" "%1"'
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James" "" "James"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\DefaultIcon" "" "$INSTDIR\James.exe,0"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\shell\open\command" "" '"$INSTDIR\James.exe"'
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities" "ApplicationName" "James"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities" "ApplicationDescription" "Assisted web browser"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities" "ApplicationIcon" "$INSTDIR\James.exe,0"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\StartMenu" "StartMenuInternet" "James"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\URLAssociations" "http" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\URLAssociations" "https" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\FileAssociations" ".htm" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\FileAssociations" ".html" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\FileAssociations" ".xhtml" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\FileAssociations" ".pdf" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\Clients\StartMenuInternet\James\Capabilities\FileAssociations" ".svg" "JamesBrowser.Page"
  WriteRegStr SHCTX "Software\RegisteredApplications" "James" "Software\Clients\StartMenuInternet\James\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; An update takes the old version out first: these stay then, so somebody who made it their default browser keeps it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey SHCTX "Software\Classes\JamesBrowser.Page"
    DeleteRegKey SHCTX "Software\Clients\StartMenuInternet\James"
    DeleteRegValue SHCTX "Software\RegisteredApplications" "James"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    ; The copy of the installer kept so an update only downloads what changed.
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\james-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
