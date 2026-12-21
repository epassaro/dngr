/* config.h for the WebAssembly build (the native build generates it with meson) */
#pragma once

#define PACKAGE "teg"
#define PACKAGE_NAME "Tenes Empanadas Graciela"
#define PACKAGE_VERSION "0.13.0"
#define PACKAGE_STRING "Tenes Empanadas Graciela 0.13.0"
#define VERSION "0.13.0"
#define GETTEXT_PACKAGE "teg"
#define LOCALEDIR "/usr/share/locale"

#define HAVE_UNISTD_H 1

/* translations: gettext() comes from i18n.cpp, tables from teg/po */
#define ENABLE_NLS 1
#define HAVE_LOCALE_H 1
