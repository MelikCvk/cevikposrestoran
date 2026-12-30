// Köprüyü gerçek cihaz olmadan denemek için sahte IntegrationHubCpp.dll.
// Derleme: x86_64-w64-mingw32-gcc -shared -O2 -s -static -o IntegrationHubCpp.dll sahte.c
#include <windows.h>
#include <wchar.h>
#define X __declspec(dllexport)
typedef void (__stdcall *serial_cb)(int, wchar_t *);
typedef void (__stdcall *state_cb)(BOOLEAN, wchar_t *);
static serial_cb serial; static state_cb state; static wchar_t last[37]; static int no = 41;
static DWORD WINAPI connect_later(void *p) { Sleep(300); state(TRUE, L"AV0000000001"); return 0; }
static DWORD WINAPI sell(void *p) {
  Sleep(300);
  wchar_t v[600];
  swprintf(v, 600, L"{\n\t\"basketID\": \"%ls\", \"message\": \"\u0130\u015flem tamam\", \"status\": 0, \"receiptNo\": %d, \"zNo\": 12, \"paymentItems\": []}", last, ++no);
  serial(3, v); return 0;
}
X void *__stdcall createCommunication(const wchar_t *n) { return (void *)1; }
X void __stdcall deleteCommunication(void *p) {}
X void __stdcall reconnect(void *p) {}
X int __stdcall getActiveDeviceIndex(void *p) { return 0; }
X wchar_t *__stdcall getFiscalInfo(void *p) { return L"{\"sections\":[{\"sectionNo\":1,\"name\":\"G\u0131da\",\"taxPercent\":1000,\"limit\":0},{\"sectionNo\":2,\"name\":\"\u0130\u00e7ki\",\"taxPercent\":2000,\"limit\":0}]}"; }
X int __stdcall sendBasket(void *p, const wchar_t *j) {
  const wchar_t *b = wcsstr(j, L"\"basketID\":\""); if (!b) return 0;
  wcsncpy(last, b + 12, 36); CreateThread(NULL, 0, sell, NULL, 0, NULL); return 1;
}
X int __stdcall sendPayment(void *p, const wchar_t *j) { return 1; }
X void __stdcall setSerialInCallback(void *p, serial_cb f) { serial = f; }
X void __stdcall setDeviceStateCallback(void *p, state_cb f) { state = f; CreateThread(NULL, 0, connect_later, NULL, 0, NULL); }
