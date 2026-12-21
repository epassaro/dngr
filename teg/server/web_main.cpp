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
 *
 * The server talks back through the JavaScript functions declared with
 * EM_JS below, which the embedder supplies on the Module object.
 */

#include <emscripten.h>

#include <cstdlib>
#include <map>
#include <memory>

#include "../common/queue_transport.h"
#include "main.h"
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

}
