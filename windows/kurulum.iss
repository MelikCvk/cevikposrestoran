; Derleme: iscc /DSurum=0.3.0 /DKaynak=...\cikti\paket windows\kurulum.iss
#ifndef Surum
  #define Surum "0.0.0"
#endif
[Setup]
AppId={{6B1B0E0B-6B0B-4E55-9C0B-5E1D7B8C2A41}
AppName=ÇevikPOS Restoran
AppVersion={#Surum}
AppPublisher=ÇevikPOS
DefaultDirName={autopf}\CevikPOS
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=cikti
OutputBaseFilename=CevikPOS-Kurulum-{#Surum}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Languages]
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"

[InstallDelete]
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "{#Kaynak}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "kur.mjs"; DestDir: "{app}\baslatici"; Flags: ignoreversion
Source: "cikti\vc_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Run]
Filename: "{commondesktop}\CevikPOS Kasa.url"; Description: "Kasayı aç"; Flags: postinstall shellexec nowait skipifsilent

[UninstallRun]
Filename: "{app}\node\node.exe"; Parameters: """{app}\baslatici\kur.mjs"" kaldir"; Flags: runhidden waituntilterminated; RunOnceId: "Kaldir"

[Code]
var
  MerkezSayfa: TInputQueryWizardPage;
  AgSayfa: TInputOptionWizardPage;

procedure InitializeWizard;
begin
  MerkezSayfa := CreateInputQueryPage(wpWelcome, 'Merkez bağlantısı', 'Şube bilgilerini girin.',
    'Bu bilgiler merkez panelinde şube eklenince verilir. Merkez yoksa veya güncelleme yapıyorsanız boş bırakın.');
  MerkezSayfa.Add('Merkez adresi (https://...):', False);
  MerkezSayfa.Add('Şube anahtarı (rp_...):', False);
  MerkezSayfa.Values[0] := ExpandConstant('{param:MERKEZ|}');
  MerkezSayfa.Values[1] := ExpandConstant('{param:ANAHTAR|}');
  AgSayfa := CreateInputOptionPage(MerkezSayfa.ID, 'Tablet ve diğer bilgisayarlar', 'Bu kasaya başka cihazlar bağlanacak mı?',
    'Garson tableti, mutfak ekranı veya kiosk kullanacaksanız işaretleyin. Misafirlerin bağlandığı wifi''dan ayrı, parolalı bir ağ kullanın.', False, False);
  AgSayfa.Add('Aynı ağdaki cihazlar bağlanabilsin');
  AgSayfa.Values[0] := (ExpandConstant('{param:AG|0}') = '1') or FileExists(ExpandConstant('{commonappdata}\CevikPOS\ag-acik'));
end;

function Temiz(S: String): Boolean;
var I: Integer;
begin
  Result := True;
  for I := 1 to Length(S) do
    if (Ord(S[I]) < 33) or (Ord(S[I]) > 126) or (S[I] = '"') or (S[I] = '\') then Result := False;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = MerkezSayfa.ID then
  begin
    MerkezSayfa.Values[0] := Trim(MerkezSayfa.Values[0]);
    MerkezSayfa.Values[1] := Trim(MerkezSayfa.Values[1]);
    if (MerkezSayfa.Values[0] <> '') or (MerkezSayfa.Values[1] <> '') then
      if (Pos('https://', MerkezSayfa.Values[0]) <> 1) or (Pos('rp_', MerkezSayfa.Values[1]) <> 1) or not Temiz(MerkezSayfa.Values[0]) or not Temiz(MerkezSayfa.Values[1]) then
      begin
        MsgBox('Merkez adresi https:// ile, şube anahtarı rp_ ile başlamalı.', mbError, MB_OK);
        Result := False;
      end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var Kod: Integer;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\baslatici\kur.mjs')) then
    Exec(ExpandConstant('{app}\node\node.exe'), ExpandConstant('"{app}\baslatici\kur.mjs" durdur'), '', SW_HIDE, ewWaitUntilTerminated, Kod);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Kod: Integer;
  Yanit, Ag: String;
  Hata: TArrayOfString;
begin
  if CurStep <> ssPostInstall then Exit;
  WizardForm.StatusLabel.Caption := 'Gerekli Windows bileşeni kuruluyor...';
  Exec(ExpandConstant('{tmp}\vc_redist.x64.exe'), '/install /quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, Kod);
  WizardForm.StatusLabel.Caption := 'Veritabanı hazırlanıyor, birkaç dakika sürebilir...';
  if AgSayfa.Values[0] then Ag := 'true' else Ag := 'false';
  Yanit := ExpandConstant('{tmp}\yanit.json');
  SaveStringToFile(Yanit, '{"central_url":"' + MerkezSayfa.Values[0] + '","api_key":"' + MerkezSayfa.Values[1] + '","lan":' + Ag + '}', False);
  if not Exec(ExpandConstant('{app}\node\node.exe'), ExpandConstant('"{app}\baslatici\kur.mjs" kur "') + Yanit + '"', '', SW_HIDE, ewWaitUntilTerminated, Kod) or (Kod <> 0) then
  begin
    Yanit := 'Kurulum tamamlanamadı.';
    if LoadStringsFromFile(ExpandConstant('{tmp}\yanit.json.hata'), Hata) and (GetArrayLength(Hata) > 0) then Yanit := Yanit + #13#10 + Hata[0];
    Log(Yanit);
    SuppressibleMsgBox(Yanit, mbError, MB_OK, IDOK);
  end;
end;
