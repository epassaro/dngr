// gettext() for the WebAssembly build, backed by the tables of gen_i18n.py.
//
// The page picks the language with teg_set_language("es") before anything
// is printed; unknown languages fall back to the original English text.

#include <emscripten.h>

#include <cstring>

#include "i18n_table.h"
#include "libintl.h"

namespace
{
I18nCatalog const *g_catalog = nullptr;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int teg_set_language(char const *lang)
{
	g_catalog = nullptr;
	for(I18nCatalog const *c = i18n_catalogs; c->lang; ++c) {
		// "es-AR" uses "es"; "pt-BR" prefers "pt_BR" over "pt".
		std::size_t const n = std::strlen(c->lang);
		bool const exact = std::strncmp(c->lang, lang, n) == 0 && (lang[n] == 0);
		bool const region = std::strlen(lang) > 2 && n == 5 && std::strncmp(c->lang, lang, 2) == 0
		                    && c->lang[2] == '_' && std::strncmp(c->lang + 3, lang + 3, 2) == 0;
		bool const base = n == 2 && std::strncmp(c->lang, lang, 2) == 0;
		if(exact || region) {
			g_catalog = c;
			break;
		}
		if(base && !g_catalog) {
			g_catalog = c;
		}
	}
	return g_catalog != nullptr;
}

char *gettext(const char *msgid)
{
	if(!g_catalog || !msgid || !*msgid) {
		return const_cast<char *>(msgid);
	}
	std::size_t lo = 0, hi = g_catalog->count;
	while(lo < hi) {
		std::size_t const mid = (lo + hi) / 2;
		int const cmp = std::strcmp(g_catalog->entries[mid].msgid, msgid);
		if(cmp == 0) {
			return const_cast<char *>(g_catalog->entries[mid].msgstr);
		}
		if(cmp < 0) {
			lo = mid + 1;
		} else {
			hi = mid;
		}
	}
	return const_cast<char *>(msgid);
}

char *bindtextdomain(const char *, const char *dirname)
{
	return const_cast<char *>(dirname);
}

char *textdomain(const char *domainname)
{
	return const_cast<char *>(domainname);
}

}
