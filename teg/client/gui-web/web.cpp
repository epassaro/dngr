/* Tenes Empanadas Graciela
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; only version 2 of the License
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 */

/**
 * @file web.cpp
 * GUI backend for the browser.
 *
 * Every gui_* callback becomes Module.onGui(event, args) in JavaScript.
 * The page then reads the whole game state with teg_client_snapshot() (JSON)
 * and acts through the teg_client_* functions exported at the end.
 */

#include <emscripten.h>

#include <cstdio>
#include <cstring>
#include <string>

#include "../../common/common.h"
#include "../../common/fcintl.h"
#include "../../common/missions.h"
#include "../../common/tarjeta.h"
#include "../../common/protocol.h"
#include "../client.h"
#include "../globals.h"
#include "../web_bridge.h"

EM_JS(void, js_gui, (char const *event, char const *json), {
	Module.onGui(UTF8ToString(event), JSON.parse(UTF8ToString(json)));
});

namespace teg::client
{
namespace
{

ClientState *g_state;

/// Minimal JSON writer: enough for numbers, booleans, strings and arrays.
class Json {
public:
	Json& raw(char const *s)
	{
		out_ += s;
		return *this;
	}
	Json& num(long v)
	{
		out_ += std::to_string(v);
		return *this;
	}
	Json& boolean(bool v)
	{
		out_ += v ? "true" : "false";
		return *this;
	}
	Json& str(char const *s)
	{
		out_ += '"';
		for(; s && *s; ++s) {
			unsigned char const c = static_cast<unsigned char>(*s);
			if(c == '"' || c == '\\') {
				out_ += '\\';
				out_ += static_cast<char>(c);
			} else if(c < 0x20) {
				char buf[8];
				std::snprintf(buf, sizeof(buf), "\\u%04x", c);
				out_ += buf;
			} else {
				out_ += static_cast<char>(c);
			}
		}
		out_ += '"';
		return *this;
	}
	Json& key(char const *k)
	{
		comma();
		str(k);
		out_ += ':';
		return *this;
	}
	/// Separator before an array element.
	Json& item()
	{
		comma();
		return *this;
	}
	Json& open(char c)
	{
		out_ += c;
		first_ = true;
		return *this;
	}
	Json& close(char c)
	{
		out_ += c;
		first_ = false;
		return *this;
	}
	std::string const& text() const
	{
		return out_;
	}

private:
	void comma()
	{
		if(!first_) {
			out_ += ',';
		}
		first_ = false;
	}

	std::string out_;
	bool first_{true};
};

void emit(char const *event, Json const& args)
{
	js_gui(event, args.text().c_str());
}

void emit(char const *event)
{
	js_gui(event, "{}");
}

std::string g_snapshot;

void build_snapshot()
{
	ClientState& s = *g_state;
	Json j;
	j.open('{');
	j.key("status").num(client_status(s));
	j.key("numjug").num(s.game.numjug);
	j.key("observer").boolean(s.game.observer);
	j.key("myname").str(s.game.myname);
	j.key("whosTurn").num(s.game.whos_turn);
	j.key("roundNumber").num(s.game.round_number);
	j.key("whoStartedRound").num(s.game.who_started_round);
	j.key("secretMission").num(s.game.secret_mission);
	j.key("withSecretMission").boolean(s.game.with_secret_mission);
	j.key("withCommonMission").boolean(s.game.with_common_mission);
	j.key("withFogOfWar").boolean(s.game.with_fog_of_war);
	j.key("quickMode").boolean(s.game.rules == RULES_DEFENSE_2);
	j.key("cardCount").num(s.game.tarjetas_cant);

	j.key("dice").open('{');
	j.key("src").num(s.game.dados_srccountry);
	j.key("dst").num(s.game.dados_dstcountry);
	j.key("srcDice").open('[');
	for(int d: s.game.dados_src) {
		j.item().num(d);
	}
	j.close(']');
	j.key("dstDice").open('[');
	for(int d: s.game.dados_dst) {
		j.item().num(d);
	}
	j.close(']');
	j.close('}');

	j.key("placing").open('{');
	j.key("wanted").num(s.fichas.wanted);
	j.key("wantedContinents").num(s.fichas.wanted_continents);
	j.key("total").num(s.fichas.total);
	j.key("perCountry").open('[');
	for(int n: s.fichas.countries) {
		j.item().num(n);
	}
	j.close(']');
	// Continents whose bonus armies must be placed inside them.
	j.key("continents").open('[');
	for(int i = 0; i < CONT_CANT; i++) {
		if(s.fichas.wanted_continents & (1 << i)) {
			j.item().open('{');
			j.key("id").num(i);
			j.key("name").str(_(s.game.common.conts[i].name));
			j.key("required").num(s.game.common.conts[i].fichas_x_cont);
			j.key("placed").num(s.fichas.continents[i]);
			j.close('}');
		}
	}
	j.close(']');
	j.close('}');

	j.key("attack").open('{');
	j.key("src").num(s.attack.country_origen);
	j.key("dst").num(s.attack.country_destino);
	j.close('}');

	j.key("regroup").open('{');
	j.key("src").num(s.reagrupe.country_origen);
	j.key("dst").num(s.reagrupe.country_destino);
	j.close('}');

	j.key("players").open('[');
	for(auto const& p: s.players) {
		j.item().open('{');
		j.key("numjug").num(p.numjug);
		j.key("name").str(p.name);
		j.key("color").num(p.color);
		j.key("score").num(p.score);
		j.key("status").num(p.estado);
		j.key("countries").num(p.tot_countries);
		j.key("armies").num(p.tot_armies);
		j.key("cards").num(p.tot_cards);
		j.key("startedTurn").boolean(p.empezo_turno);
		j.key("human").boolean(p.human);
		j.close('}');
	}
	j.close(']');

	j.key("countries").open('[');
	for(auto const& c: s.game.common.countries) {
		j.item().open('{');
		j.key("id").num(c.id);
		j.key("name").str(_(c.name));
		j.key("continent").num(c.continente);
		j.key("owner").num(c.numjug);
		j.key("armies").num(c.ejercitos);
		j.key("regroupArmies").num(c.ejer_reagrupe);
		j.key("selected").num(c.selected);
		j.key("card").open('{');
		j.key("kind").num(c.tarjeta.tarjeta);
		j.key("owner").num(c.tarjeta.numjug);
		j.key("used").boolean(c.tarjeta.usada);
		j.close('}');
		j.close('}');
	}
	j.close(']');

	j.close('}');
	g_snapshot = j.text();
}

PCOUNTRY country_ptr(int id)
{
	if(id < 0 || id >= static_cast<int>(COUNTRIES_CANT)) {
		return nullptr;
	}
	return &g_state->game.common.countries[id];
}

}

namespace callbacks
{

TEG_STATUS gui_init(ClientState& state, int argc, char **argv)
{
	g_state = &state;
	state.game.msg_show = M_ALL;
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_main(ClientState& state)
{
	// The browser owns the event loop: return and let the page call in.
	emit("ready");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_textmsg(ClientState& state, char *aString)
{
	emit("text", Json{}.open('{').key("text").str(aString).key("level").num(web_text_level()).close('}'));
	web_set_text_level(0);
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_disconnect(ClientState& state)
{
	emit("disconnect");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_habilitado(ClientState& state, int numjug)
{
	emit("enabled", Json{}.open('{').key("numjug").num(numjug).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_connected(ClientState& state, const int *c)
{
	// c[i] != 0 when color i is already taken
	Json j;
	j.open('{').key("freeColors").open('[');
	for(int i = 0; i < static_cast<int>(maximum_player_count); i++) {
		j.item().boolean(c[i] == 0);
	}
	j.close(']').close('}');
	emit("connected", j);
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_reconnected(ClientState& state)
{
	emit("reconnected");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_status(ClientState& state)
{
	emit("status");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_start(ClientState& state)
{
	emit("start");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_fichas(ClientState& state, int cant, int conts)
{
	emit("placeArmies", Json{}.open('{').key("count").num(cant).key("continents").num(conts).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_turn(ClientState& state, PCPLAYER pJ)
{
	emit("turn", Json{}.open('{').key("numjug").num(pJ ? pJ->numjug : -1).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_country(ClientState& state, int p)
{
	emit("country", Json{}.open('{').key("id").num(p).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_country_select(ClientState& state, int country)
{
	emit("countrySelect", Json{}.open('{').key("id").num(country).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_tropas(ClientState& state, int src, int dst, int cant)
{
	// After a conquest: the page asks how many armies to move (0..cant).
	emit("moveAfterConquest", Json{}.open('{').key("src").num(src).key("dst").num(dst).key("max").num(cant).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_tarjeta(ClientState& state, int country)
{
	emit("card", Json{}.open('{').key("country").num(country).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_dados(ClientState& state)
{
	emit("dice");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_reagrupe(ClientState& state, int src, int dst, int cant)
{
	// The page asks how many armies to move (1..cant).
	emit("regroup", Json{}.open('{').key("src").num(src).key("dst").num(dst).key("max").num(cant).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_sensi(ClientState& state)
{
	emit("sensitive");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_attack(ClientState& state, int src, int dst)
{
	emit("attack", Json{}.open('{').key("src").num(src).key("dst").num(dst).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_canje(ClientState& state, int cant, int p1, int p2, int p3)
{
	emit("exchange", Json{}.open('{').key("armies").num(cant)
	     .key("countries").open('[').item().num(p1).item().num(p2).item().num(p3).close(']').close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_lost(ClientState& state, int numjug)
{
	emit("lost", Json{}.open('{').key("numjug").num(numjug).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_surrender(ClientState& state, int numjug)
{
	emit("surrender", Json{}.open('{').key("numjug").num(numjug).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_winner(ClientState& state, int numjug, int mission)
{
	emit("winner", Json{}.open('{').key("numjug").num(numjug).key("mission").num(mission).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_mission(ClientState& state)
{
	emit("mission");
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_textplayermsg(ClientState& state, char const *n, int nj, char const *m)
{
	emit("chat", Json{}.open('{').key("name").str(n).key("numjug").num(nj).key("text").str(m).close('}'));
	return TEG_STATUS_SUCCESS;
}

TEG_STATUS gui_scores(ClientState& state)
{
	emit("scores");
	return TEG_STATUS_SUCCESS;
}

}
}

using namespace teg::client;

extern "C" {

/// JSON with everything the page needs to draw. Valid until the next call.
EMSCRIPTEN_KEEPALIVE char const *teg_client_snapshot()
{
	build_snapshot();
	return g_snapshot.c_str();
}

/// JSON array: for each country, the ids of its neighbours. Valid until the next call.
EMSCRIPTEN_KEEPALIVE char const *teg_client_adjacency()
{
	static std::string text;
	Json j;
	j.open('[');
	for(int a = 0; a < static_cast<int>(COUNTRIES_CANT); a++) {
		j.item().open('[');
		for(int b = 0; b < static_cast<int>(COUNTRIES_CANT); b++) {
			if(a != b && countries_eslimitrofe(a, b)) {
				j.item().num(b);
			}
		}
		j.close(']');
	}
	j.close(']');
	text = j.text();
	return text.c_str();
}

/// Connect (the page has already opened the channel to the host).
EMSCRIPTEN_KEEPALIVE int teg_client_connect(char const *name, int observer)
{
	std::snprintf(g_state->game.myname, sizeof(g_state->game.myname), "%s", name);
	g_state->game.observer = observer;
	if(teg_connect(*g_state) != TEG_STATUS_SUCCESS) {
		return 0;
	}
	out_id(*g_state);
	return 1;
}

EMSCRIPTEN_KEEPALIVE void teg_client_disconnect()
{
	if(g_state->connection) {
		teg_disconnect(*g_state);
	}
}

EMSCRIPTEN_KEEPALIVE void teg_client_choose_color(int color)
{
	out_color(*g_state, color);
}

EMSCRIPTEN_KEEPALIVE void teg_client_set_game_options(int secret_mission, int common_mission,
        int fog_of_war, int armies1, int armies2, int quick_mode)
{
	// the protocol asks for "conquer the world", the opposite of secret missions
	out_set_typeofgame(*g_state, !secret_mission, fog_of_war, common_mission, armies1, armies2);
	out_set_rules(*g_state, quick_mode ? RULES_DEFENSE_2 : RULES_TEG);
}

EMSCRIPTEN_KEEPALIVE void teg_client_start()
{
	out_start(*g_state);
}

EMSCRIPTEN_KEEPALIVE void teg_client_add_robot()
{
	out_robot(*g_state);
}

EMSCRIPTEN_KEEPALIVE void teg_client_chat(char const *text)
{
	out_mensaje(*g_state, const_cast<char *>(text));
}

/// Left click (\p add) or right click on a country, depending on the phase.
EMSCRIPTEN_KEEPALIVE void teg_client_country_click(int id, int add)
{
	PCOUNTRY p = country_ptr(id);
	if(!p) {
		return;
	}
	switch(client_status(*g_state)) {
	case PLAYER_STATUS_FICHAS:
	case PLAYER_STATUS_FICHAS2:
	case PLAYER_STATUS_FICHASC:
		if(add) {
			fichas_add(*g_state, p);
		} else {
			fichas_sub(*g_state, p);
		}
		break;
	case PLAYER_STATUS_ATAQUE:
	case PLAYER_STATUS_TROPAS:
		if(add) {
			attack_click(*g_state, p);
		}
		break;
	case PLAYER_STATUS_REAGRUPE:
		if(add) {
			reagrupe_click(*g_state, p);
		}
		break;
	default:
		break;
	}
}

EMSCRIPTEN_KEEPALIVE void teg_client_country_hover(int id, int enter)
{
	PCOUNTRY p = country_ptr(id);
	if(!p) {
		return;
	}
	switch(client_status(*g_state)) {
	case PLAYER_STATUS_FICHAS:
	case PLAYER_STATUS_FICHAS2:
	case PLAYER_STATUS_FICHASC:
		enter ? fichas_enter(*g_state, p) : fichas_leave(*g_state, p);
		break;
	case PLAYER_STATUS_ATAQUE:
	case PLAYER_STATUS_TROPAS:
		enter ? attack_enter(*g_state, p) : attack_leave(*g_state, p);
		break;
	case PLAYER_STATUS_REAGRUPE:
		enter ? reagrupe_enter(*g_state, p) : reagrupe_leave(*g_state, p);
		break;
	default:
		break;
	}
}

/// Send the placed armies. Returns 1 when sent, 0 when the placement is incomplete.
EMSCRIPTEN_KEEPALIVE int teg_client_send_armies()
{
	return fichas_out(*g_state) == TEG_STATUS_SUCCESS;
}

EMSCRIPTEN_KEEPALIVE void teg_client_reset_attack()
{
	attack_pre_reset(*g_state);
}

EMSCRIPTEN_KEEPALIVE void teg_client_repeat_attack()
{
	attackre_out(*g_state);
}

EMSCRIPTEN_KEEPALIVE void teg_client_move_after_conquest(int src, int dst, int count)
{
	out_tropas(*g_state, src, dst, count);
}

EMSCRIPTEN_KEEPALIVE int teg_client_start_regroup()
{
	return reagrupe_init(*g_state) == TEG_STATUS_SUCCESS;
}

EMSCRIPTEN_KEEPALIVE void teg_client_regroup(int src, int dst, int count)
{
	reagrupe_out(*g_state, src, dst, count);
}

EMSCRIPTEN_KEEPALIVE void teg_client_get_card()
{
	out_tarjeta(*g_state);
}

/* Claim the 2 armies of a card (the page ends the turn right after, as the
 * rules give them "at the end of the turn") */
EMSCRIPTEN_KEEPALIVE void teg_client_card_armies(int country)
{
	ejer2_out(*g_state, country);
}

EMSCRIPTEN_KEEPALIVE int teg_client_exchange(int c1, int c2, int c3)
{
	return canje_out(*g_state, c1, c2, c3) == TEG_STATUS_SUCCESS;
}

EMSCRIPTEN_KEEPALIVE void teg_client_end_turn()
{
	out_endturn(*g_state);
}

EMSCRIPTEN_KEEPALIVE void teg_client_surrender()
{
	out_surrender(*g_state);
}

EMSCRIPTEN_KEEPALIVE void teg_client_request_mission()
{
	out_missions(*g_state);
}

/// Ask the server for the player list (names, totals, human or robot).
EMSCRIPTEN_KEEPALIVE void teg_client_request_status()
{
	if(g_state->connection) {
		out_status(*g_state);
	}
}

EMSCRIPTEN_KEEPALIVE void teg_client_request_scores()
{
	out_scores(*g_state);
}

/// Text of mission \p number (-1: this player's secret mission).
EMSCRIPTEN_KEEPALIVE char const *teg_client_mission_text(int number)
{
	static std::string text;
	text = missions_get_name(g_state->game.common, number < 0 ? g_state->game.secret_mission : number);
	return text.c_str();
}

}
