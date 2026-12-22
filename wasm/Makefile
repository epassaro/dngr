# Builds the three WebAssembly modules of TEG:
#   teg-server.js/.wasm  game server, runs in the host's page
#   teg-client.js/.wasm  game logic of a human player, driven by the web UI
#   teg-robot.js/.wasm   computer player; one module instance per robot
#
# Usage: source ../.emsdk/emsdk_env.sh && make

SRC := ../teg
OUT ?= ../web/public/wasm
OBJ := ../build/wasm

CXX := em++
CXXFLAGS := -std=gnu++20 -O2 -fsigned-char -DHAVE_CONFIG_H -DNDEBUG -include config.h \
	-I. -I$(SRC) -I$(SRC)/common -I$(SRC)/client \
	-Wall -Wno-unused-parameter -Wno-unused-variable -Wno-unused-but-set-variable \
	-Wno-unused-function -Wno-sign-compare
LDFLAGS := -O2 -sMODULARIZE=1 -sENVIRONMENT=web,worker,node \
	-sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=0 \
	-sEXPORT_ES6=1 -sEXPORTED_RUNTIME_METHODS=UTF8ToString,stringToNewUTF8,lengthBytesUTF8,HEAPU8,wasmMemory \
	-sEXPORTED_FUNCTIONS=_malloc,_free

COMMON := net transport queue_transport share common parser tarjeta country cont missions stats scores execute
SERVER := player sernet countries play turno console helper missions options xmlscores fow main web_main
CLIENT := player misc inputfd outputfd helper fichas attack reagrupe ejer2 canje web_bridge
ROBOT := main gui ai ai_msg ai_misc ai_fichas

LANGS ?= es
I18N_O := $(OBJ)/i18n.o $(OBJ)/i18n_table.o

COMMON_O := $(COMMON:%=$(OBJ)/common/%.o) $(I18N_O)
SERVER_O := $(SERVER:%=$(OBJ)/server/%.o)
CLIENT_O := $(CLIENT:%=$(OBJ)/client/%.o)
GUIWEB_O := $(OBJ)/client/main.o $(OBJ)/client/gui-web/web.o
ROBOT_O := $(ROBOT:%=$(OBJ)/robot/%.o)

all: $(OUT)/teg-server.js $(OUT)/teg-client.js $(OUT)/teg-robot.js

$(OUT)/teg-server.js: $(SERVER_O) $(COMMON_O)
	@mkdir -p $(@D)
	$(CXX) $(LDFLAGS) -sEXPORT_NAME=createTegServer -sINVOKE_RUN=0 $^ -o $@

$(OUT)/teg-client.js: $(GUIWEB_O) $(CLIENT_O) $(COMMON_O)
	@mkdir -p $(@D)
	$(CXX) $(LDFLAGS) -sEXPORT_NAME=createTegClient -sEXPORTED_FUNCTIONS=_main,_malloc,_free $^ -o $@

$(OUT)/teg-robot.js: $(ROBOT_O) $(CLIENT_O) $(COMMON_O)
	@mkdir -p $(@D)
	$(CXX) $(LDFLAGS) -sEXPORT_NAME=createTegRobot -sEXPORTED_FUNCTIONS=_main,_malloc,_free $^ -o $@

# server/main.cpp keeps game_init() & co. but its main() is replaced by web_main.cpp
$(OBJ)/server/main.o: CXXFLAGS += -DTEGSERVER_OMIT_MAIN

$(OBJ)/i18n_table.cpp: gen_i18n.py $(LANGS:%=$(SRC)/po/%.po) $(wildcard po/*.overrides.po)
	@mkdir -p $(@D)
	python3 gen_i18n.py $@ $(LANGS:%=$(SRC)/po/%.po)

$(OBJ)/i18n_table.o: $(OBJ)/i18n_table.cpp i18n_table.h
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(OBJ)/i18n.o: i18n.cpp i18n_table.h libintl.h
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(OBJ)/%.o: $(SRC)/%.cpp config.h
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -c $< -o $@

# Header dependencies (-MMD): changing a struct in a header rebuilds every
# object that uses it, so the three modules never mix layouts.
CXXFLAGS += -MMD -MP
-include $(shell find $(OBJ) -name '*.d' 2>/dev/null)

clean:
	rm -rf $(OBJ) $(OUT)

.PHONY: all clean
