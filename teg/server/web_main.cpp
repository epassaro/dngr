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
 * @file web_main.cpp
 * Entry points of the server when built for WebAssembly.
 *
 * There is no socket and no select() loop: the embedding JavaScript owns the
 * connections (WebRTC data channels, in-page robots) and calls in here.
 *
 *   teg_server_init(seed)          once, before anything else
 *   id = teg_server_open()         a peer connected
 *   teg_server_feed(id, ptr, len)  bytes received from that peer
 *   teg_server_hangup(id)          the peer went away
 *   teg_server_detach_all()        after restoring a saved memory: see below
 *
 * The server talks back through the JavaScript functions declared with
 * EM_JS below, which the embedder supplies on the Module object.
 */

#include <emscripten.h>

#include <cstdlib>
#include <map>
#include <memory>
#include <vector>

#include "../common/queue_transport.h"
#include "main.h"
#include "player.h"
#include "server.h"

EM_JS(void, js_server_send, (int id, char const *data, int len), {
	Module.onSend(id, UTF8ToString(data, len));
});

EM_JS(void, js_server_closed, (int id), {
	Module.onClosed(id);
});

EM_JS(void, js_server_launch_robot, (int id), {
	Module.onLaunchRobot(id);
});

namespace teg::server
{

namespace
{

ServerState *g_state;
int g_next_id = 1;
std::map<int, std::shared_ptr<QueueTransport>> g_connections;

std::shared_ptr<QueueTransport> new_connection(int& id)
{
	id = g_next_id++;
	int const my_id = id;
	auto connection = std::make_shared<QueueTransport>(
	[my_id](char const *data, std::size_t len) {
		js_server_send(my_id, data, static_cast<int>(len));
	},
	[my_id]() {
		g_connections.erase(my_id);
		js_server_closed(my_id);
	});
	g_connections[id] = connection;
	return connection;
}

/// Process every complete line buffered for \p id.
void drain(int id)
{
	auto it = g_connections.find(id);
	if(it == g_connections.end()) {
		return;
	}
	// Keep the transport alive while the server may close and drop it.
	auto connection = it->second;
	std::shared_ptr<Transport> as_transport = connection;
	while(connection->readable()) {
		if(play_teg(*g_state, as_transport) == TEG_STATUS_CONNCLOSED) {
			player_kick_unparent_robots(*g_state);
			break;
		}
	}
}

}

/// Replaces the fork()+exec() of the native build (see helper.cpp).
TEG_STATUS web_launch_robot(std::shared_ptr<Transport>& robot_connection)
{
	int id;
	robot_connection = new_connection(id);
	js_server_launch_robot(id);
	return TEG_STATUS_SUCCESS;
}

}

using namespace teg::server;

extern "C" {

EMSCRIPTEN_KEEPALIVE void teg_server_init(unsigned seed)
{
	g_state = new ServerState;
	server_init(*g_state);
	game_init(*g_state);
	g_state->server.with_console = false;
	g_state->server.kick_unparent_robots = true;
	g_state->game.seed = seed;
	srand(seed);
}

EMSCRIPTEN_KEEPALIVE int teg_server_open()
{
	int id;
	add_connection(*g_state, new_connection(id));
	return id;
}

EMSCRIPTEN_KEEPALIVE void teg_server_feed(int id, char const *data, int len)
{
	auto it = g_connections.find(id);
	if(it == g_connections.end()) {
		return;
	}
	it->second->feed(data, static_cast<std::size_t>(len));
	drain(id);
}

EMSCRIPTEN_KEEPALIVE void teg_server_hangup(int id)
{
	auto it = g_connections.find(id);
	if(it == g_connections.end()) {
		return;
	}
	it->second->feed_eof();
	drain(id);
}


/**
 * Saved games: the page keeps a copy of this module's memory and, to resume,
 * loads it into a fresh instance. The connections in that memory belong to
 * peers that are gone. Unlike a hangup, which makes a player leave (its turn
 * passes, and the game ends when one or no player is left), this marks every
 * player as disconnected *keeping its seat and its state*, so each one comes
 * back with the usual reconnection (same name) right where it was.
 * Observers are dropped.
 */
EMSCRIPTEN_KEEPALIVE void teg_server_detach_all()
{
	ServerState& state = *g_state;
	std::vector<PSPLAYER> observers;

	player_map(state, [&state, &observers](PSPLAYER pJ) {
		if(!pJ->is_player) {
			observers.push_back(pJ);
			return;
		}
		if(pJ->estado == PLAYER_STATUS_DESCONECTADO) {
			return;
		}
		if(player_is_playing(pJ)) {
			state.game.playing--;
		}
		state.game.players--;
		state.game.connections--;
		pJ->status_before_discon = pJ->estado;
		pJ->estado = PLAYER_STATUS_DESCONECTADO;
		pJ->connection.reset();
	}, PlayerMapPolicy::everyone);

	for(PSPLAYER pJ : observers) {
		state.game.connections--;
		pJ->connection.reset();
		player_erase(state, pJ);
	}

	// Nothing may write to the old peers: drop every transport quietly.
	g_connections.clear();
}

}

