// CIDShow arayan numara cihazı köprüsü. Üreticinin cid.dll kitaplığını yükler, aramaları standart çıkışa yazar.
// Derleme: x86_64-w64-mingw32-gcc -O2 -s -municode -static -Wall -Wl,--no-insert-timestamp -o arayan-koprusu.exe kopru.c
// Çıkış satırı : C\t<hat>\t<numara>   D\t<model>\t<seri>\n (cihaz değişince)   H\t<hata>   A (hazır). Giriş kapanınca biter.
#include <windows.h>
#include <stdio.h>
#include <string.h>

typedef void (__stdcall *caller_cb)(wchar_t *serial, wchar_t *line, wchar_t *phone, wchar_t *at, wchar_t *other);
typedef void (__stdcall *signal_cb)(wchar_t *model, wchar_t *serial, int, int, int, int);
typedef void (__cdecl *set_t)(caller_cb, signal_cb);

static CRITICAL_SECTION lock;
static HANDLE pipe;

static void out(const char *head, const wchar_t *a, const wchar_t *b) {
  char buf[600]; int len = snprintf(buf, sizeof buf, "%s", head);
  const wchar_t *v[2] = { a, b };
  for (int i = 0; i < 2 && v[i]; i++) {
    buf[len++] = '\t';
    int n = WideCharToMultiByte(CP_UTF8, 0, v[i], -1, buf + len, 280, NULL, NULL);
    if (n <= 0) n = 1; // sığmayan veya bozuk değer boş geçilir
    buf[len + n - 1] = 0;
    for (char *p = buf + len; *p; p++) if (*p == '\n' || *p == '\r' || *p == '\t') *p = ' ';
    len += n - 1;
  }
  buf[len++] = '\n';
  EnterCriticalSection(&lock);
  DWORD w; if (!WriteFile(pipe, buf, (DWORD)len, &w, NULL)) ExitProcess(7);
  LeaveCriticalSection(&lock);
}
static void __stdcall on_call(wchar_t *serial, wchar_t *line, wchar_t *phone, wchar_t *at, wchar_t *other) { (void)serial; (void)at; (void)other; out("C", line ? line : L"", phone ? phone : L""); }
static void __stdcall on_signal(wchar_t *model, wchar_t *serial, int a, int b, int c, int d) {
  (void)a; (void)b; (void)c; (void)d;
  static wchar_t last[200] = L"?"; wchar_t now[200];
  _snwprintf(now, 199, L"%ls|%ls", model ? model : L"", serial ? serial : L""); now[199] = 0;
  if (!wcscmp(now, last)) return; // kitaplık sinyali saniyede birkaç kez bildirir
  wcscpy(last, now); out("D", model ? model : L"", serial ? serial : L"");
}
static DWORD WINAPI watch(void *h) { char c; DWORD n; while (ReadFile((HANDLE)h, &c, 1, &n, NULL) && n) { } ExitProcess(0); }

int wmain(int argc, wchar_t **argv) {
  InitializeCriticalSection(&lock);
  pipe = GetStdHandle(STD_OUTPUT_HANDLE);
  SetStdHandle(STD_OUTPUT_HANDLE, GetStdHandle(STD_ERROR_HANDLE));
  if (argc < 2) { out("H", L"Eksik parametre", NULL); return 2; }
  HMODULE m = LoadLibraryExW(argv[1], NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
  if (!m) { wchar_t e[96]; swprintf(e, 96, L"cid.dll y\u00fcklenemedi (Windows hatas\u0131 %lu). 64 bit s\u00fcr\u00fcm\u00fcn\u00fc kopyalay\u0131n.", GetLastError()); out("H", e, NULL); return 3; }
  set_t set = (set_t)(void *)GetProcAddress(m, "SetEvents");
  if (!set) { out("H", L"cid.dll bu s\u00fcr\u00fcmle uyumlu de\u011fil", NULL); return 4; }
  set(on_call, on_signal);
  out("A", NULL, NULL);
  CreateThread(NULL, 0, watch, GetStdHandle(STD_INPUT_HANDLE), 0, NULL);
  MSG msg; // kitaplık zamanlayıcı kullanır; ileti döngüsü olmadan çalışmaz
  while (GetMessageW(&msg, NULL, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  return 0;
}
