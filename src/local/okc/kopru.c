// Token (Beko) yazarkasa köprüsü. IntegrationHubCpp.dll'i yükler, stdin/stdout ile konuşur.
// Ayrı süreçtir: üretici kitaplığı çökerse kasa programı çalışmaya devam eder.
// Derleme: x86_64-w64-mingw32-gcc -O2 -s -municode -static -Wl,--no-insert-timestamp -o okc-koprusu.exe kopru.c
// Giriş satırı : <no>\t<B|O|I|M|R>\t<json>     B sepet, O ödeme, I mali bilgi, M cihaz modeli, R yeniden bağlan
// Çıkış satırı : Y\t<no>\t<sonuç>   D\t<0|1>\t<mali no>   S\t<tür>\t<json>   H\t<hata>   A (hazır)
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef void *(__stdcall *create_t)(const wchar_t *);
typedef void (__stdcall *ptr_t)(void *);
typedef int (__stdcall *index_t)(void *);
typedef int (__stdcall *send_t)(void *, const wchar_t *);
typedef wchar_t *(__stdcall *info_t)(void *);
typedef void (__stdcall *serial_cb)(int, wchar_t *);
typedef void (__stdcall *state_cb)(BOOLEAN, wchar_t *);
typedef void (__stdcall *setserial_t)(void *, serial_cb);
typedef void (__stdcall *setstate_t)(void *, state_cb);

static CRITICAL_SECTION lock;
static HANDLE pipe;

// Satır yapısı bozulmasın diye değerdeki satır sonu ve sekmeler boşluğa çevrilir (JSON'da anlamı değişmez).
static void out(const char *head, const wchar_t *value) {
  int n = value ? WideCharToMultiByte(CP_UTF8, 0, value, -1, NULL, 0, NULL, NULL) : 0;
  size_t h = strlen(head), len = h;
  char *b = malloc(h + n + 3);
  if (!b) return;
  memcpy(b, head, h);
  if (n > 0) {
    b[len++] = '\t';
    WideCharToMultiByte(CP_UTF8, 0, value, -1, b + len, n, NULL, NULL);
    for (char *p = b + len; *p; p++) if (*p == '\n' || *p == '\r' || *p == '\t') *p = ' ';
    len += n - 1;
  }
  b[len++] = '\n';
  EnterCriticalSection(&lock);
  for (size_t at = 0; at < len;) { DWORD w; if (!WriteFile(pipe, b + at, (DWORD)(len - at), &w, NULL)) ExitProcess(7); at += w; }
  LeaveCriticalSection(&lock);
  free(b);
}
static void __stdcall on_serial(int type, wchar_t *value) { char h[32]; snprintf(h, sizeof h, "S\t%d", type); out(h, value ? value : L""); }
static void __stdcall on_state(BOOLEAN connected, wchar_t *id) { out(connected ? "D\t1" : "D\t0", id ? id : L""); }

static wchar_t *wide(const char *s) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
  wchar_t *w = n > 0 ? malloc(n * sizeof(wchar_t)) : NULL;
  if (w) MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n);
  return w;
}

int wmain(int argc, wchar_t **argv) {
  InitializeCriticalSection(&lock);
  // Üretici kitaplığı kendi günlüğünü standart çıkışa yazar; bizim kanalımızla karışmasın diye hata çıkışına çevrilir.
  pipe = GetStdHandle(STD_OUTPUT_HANDLE);
  SetStdHandle(STD_OUTPUT_HANDLE, GetStdHandle(STD_ERROR_HANDLE));
  if (argc < 3) { out("H", L"Eksik parametre"); return 2; }
  if (argc > 3) SetDllDirectoryW(argv[3]); // Microsoft çalışma zamanı kurulu değilse buradan alınır
  HMODULE m = LoadLibraryExW(argv[1], NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
  if (!m) { wchar_t e[96]; swprintf(e, 96, L"Yazarkasa kitapl\u0131\u011f\u0131 y\u00fcklenemedi (Windows hatas\u0131 %lu)", GetLastError()); out("H", e); return 3; }
#define GET(t, n) t n = (t)(void *)GetProcAddress(m, #n); if (!n) { out("H", L"Yazarkasa kitapl\u0131\u011f\u0131 bu s\u00fcr\u00fcmle uyumlu de\u011fil: " #n); return 4; }
  GET(create_t, createCommunication) GET(ptr_t, deleteCommunication) GET(ptr_t, reconnect) GET(index_t, getActiveDeviceIndex)
  GET(send_t, sendBasket) GET(send_t, sendPayment) GET(info_t, getFiscalInfo) GET(setserial_t, setSerialInCallback) GET(setstate_t, setDeviceStateCallback)
  void *c = createCommunication(argv[2]);
  if (!c) { out("H", L"Yazarkasa ba\u011flant\u0131s\u0131 ba\u015flat\u0131lamad\u0131"); return 5; }
  setSerialInCallback(c, on_serial);
  setDeviceStateCallback(c, on_state);
  out("A", NULL);

  size_t cap = 1 << 20;
  char *line = malloc(cap);
  if (!line) return 6;
  while (fgets(line, (int)cap, stdin)) {
    line[strcspn(line, "\r\n")] = 0;
    char *cmd = strchr(line, '\t');
    if (!cmd) continue;
    *cmd++ = 0;
    char *json = strchr(cmd, '\t');
    if (json) *json++ = 0; else json = cmd + strlen(cmd);
    char head[64];
    snprintf(head, sizeof head, "Y\t%.40s", line);
    if (*cmd == 'I') {
      wchar_t *v = getFiscalInfo(c);
      // Cihaz yokken kitaplık -1 adresi döndürüyor.
      out(head, (UINT_PTR)v > 0xffff && (INT_PTR)v != -1 ? v : L""); continue;
    }
    int r = 0;
    if (*cmd == 'M') r = getActiveDeviceIndex(c);
    else if (*cmd == 'R') { reconnect(c); r = 1; }
    else if (*cmd == 'B' || *cmd == 'O') { wchar_t *w = wide(json); if (w) r = *cmd == 'B' ? sendBasket(c, w) : sendPayment(c, w); free(w); }
    wchar_t v[16]; swprintf(v, 16, L"%d", r); out(head, v);
  }
  deleteCommunication(c);
  ExitProcess(0); // kitaplığın arka plan iş parçacıkları beklenmez
}
