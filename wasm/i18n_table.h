// Translation tables of the WebAssembly build (see gen_i18n.py).
#pragma once

#include <cstddef>

struct I18nEntry {
	char const *msgid;
	char const *msgstr;
};

struct I18nCatalog {
	char const *lang;
	I18nEntry const *entries; ///< sorted by msgid (byte order)
	std::size_t count;
};

/// Terminated by an entry with lang == nullptr.
extern const I18nCatalog i18n_catalogs[];
