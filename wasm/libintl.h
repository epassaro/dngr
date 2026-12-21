// Minimal libintl replacement for the WebAssembly build (see i18n.cpp).
#pragma once

#ifdef __cplusplus
extern "C" {
#endif

char *gettext(const char *msgid);
char *bindtextdomain(const char *domainname, const char *dirname);
char *textdomain(const char *domainname);

#ifdef __cplusplus
}
#endif
