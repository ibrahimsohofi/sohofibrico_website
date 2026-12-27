#!/usr/bin/env bash
# Local MySQL 8.4 LTS for development, without root.
#
#   bash backend/scripts/local-mysql.sh install   # download server + missing shared libraries (once)
#   bash backend/scripts/local-mysql.sh start     # initialise on first run, start, create DBs + app user
#   bash backend/scripts/local-mysql.sh stop
#   bash backend/scripts/local-mysql.sh status
#   bash backend/scripts/local-mysql.sh sql [args] # mysql client as root (e.g. sql -e "SHOW TABLES" products_manager)
#
# Binaries live in $SOHOFI_MYSQL_HOME (default ~/.cache/sohofi-mysql) and can be re-downloaded.
# Data lives in backend/.mysql (git-ignored). Credentials come from backend/.env (DB_*).
# Development only: production uses a managed MySQL 8 server.
set -euo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MYSQL_VERSION="8.4.3"
ARCH="$(uname -m)"
case "$ARCH" in
  aarch64|arm64) PKG_ARCH="aarch64"; DEB_ARCH="arm64"; UBUNTU_POOL="http://ports.ubuntu.com/ubuntu-ports/pool" ;;
  x86_64|amd64) PKG_ARCH="x86_64"; DEB_ARCH="amd64"; UBUNTU_POOL="http://archive.ubuntu.com/ubuntu/pool" ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac
TARBALL="mysql-${MYSQL_VERSION}-linux-glibc2.17-${PKG_ARCH}-minimal"
HOME_DIR="${SOHOFI_MYSQL_HOME:-$HOME/.cache/sohofi-mysql}"
BASE_DIR="$HOME_DIR/$TARBALL"
LIB_DIR="$HOME_DIR/lib"
RUN_DIR="$BACKEND_DIR/.mysql"
DATA_DIR="$RUN_DIR/data"
SOCKET="$RUN_DIR/mysql.sock"
PID_FILE="$RUN_DIR/mysqld.pid"
LOG_FILE="$RUN_DIR/mysqld.log"
CNF="$RUN_DIR/my.cnf"

# backend/.env -> DB_* (only simple KEY=value lines are read)
if [[ -f "$BACKEND_DIR/.env" ]]; then
  while IFS='=' read -r key value; do
    [[ "$key" =~ ^(DB_HOST|DB_PORT|DB_NAME|DB_USER|DB_PASSWORD)$ ]] && export "$key=${value%$'\r'}"
  done < <(grep -E '^[A-Z_]+=' "$BACKEND_DIR/.env")
fi
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-products_manager}"
DB_USER="${DB_USER:-sohofi_shop}"
DB_PASSWORD="${DB_PASSWORD:-}"
TEST_DB="sohofi_checkout_test"
ACCOUNT_TEST_DB="sohofi_account_test"

export LD_LIBRARY_PATH="$LIB_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
mysql_root() { "$BASE_DIR/bin/mysql" --no-defaults --protocol=socket --socket="$SOCKET" -uroot "$@"; }

has_lib() { ldconfig -p 2>/dev/null | grep -q "$1" || [[ -e "$LIB_DIR/$1" ]]; }

fetch_deb_lib() { # fetch_deb_lib <url> : extract every .so from a .deb into $LIB_DIR
  local tmp; tmp="$(mktemp -d)"
  curl -fsSL --max-time 120 -o "$tmp/pkg.deb" "$1"
  dpkg -x "$tmp/pkg.deb" "$tmp/x"
  find "$tmp/x" -name '*.so*' -exec cp -P {} "$LIB_DIR/" \;
  rm -rf "$tmp"
}

install() {
  mkdir -p "$HOME_DIR" "$LIB_DIR"
  if [[ ! -x "$BASE_DIR/bin/mysqld" ]]; then
    echo "Downloading MySQL $MYSQL_VERSION ($PKG_ARCH)..."
    curl -fSL --max-time 600 -o "$HOME_DIR/mysql.tar.xz" \
      "https://downloads.mysql.com/archives/get/p/23/file/${TARBALL}.tar.xz"
    tar -xf "$HOME_DIR/mysql.tar.xz" -C "$HOME_DIR"
    rm -f "$HOME_DIR/mysql.tar.xz"
  fi
  # Shared libraries the generic tarball expects but Ubuntu 24.04 may not ship.
  if ! has_lib libaio.so.1; then
    (cd "$HOME_DIR" && rm -f libaio*.deb && apt-get download "libaio1t64:$DEB_ARCH" >/dev/null 2>&1) \
      && dpkg -x "$HOME_DIR"/libaio1t64_*.deb "$HOME_DIR/aio" \
      && find "$HOME_DIR/aio" -name 'libaio.so.1t64*' -exec cp -P {} "$LIB_DIR/" \; \
      && ln -sf libaio.so.1t64 "$LIB_DIR/libaio.so.1" \
      || fetch_deb_lib "$UBUNTU_POOL/main/liba/libaio/libaio1t64_0.3.113-6build1.1_${DEB_ARCH}.deb"
    [[ -e "$LIB_DIR/libaio.so.1" ]] || ln -sf libaio.so.1t64 "$LIB_DIR/libaio.so.1"
  fi
  if ! has_lib libnuma.so.1; then
    # libnuma1 ships in the `numactl` source package; apt-get download needs an apt index, so fall
    # back to fetching the .deb straight from the Ubuntu pool.
    (cd "$HOME_DIR" && rm -f libnuma*.deb && apt-get download "libnuma1:$DEB_ARCH" >/dev/null 2>&1) \
      && dpkg -x "$HOME_DIR"/libnuma1_*.deb "$HOME_DIR/numa" \
      && find "$HOME_DIR/numa" -name 'libnuma.so*' -exec cp -P {} "$LIB_DIR/" \; \
      || fetch_deb_lib "$UBUNTU_POOL/main/n/numactl/libnuma1_2.0.18-1ubuntu0.24.04.1_${DEB_ARCH}.deb"
  fi
  # ncurses 5 is only needed by the interactive `mysql` client.
  if ! has_lib libncurses.so.5; then
    for pkg in libtinfo5_6.4-4 libncurses5_6.4-4; do
      fetch_deb_lib "http://ftp.debian.org/debian/pool/main/n/ncurses/${pkg}_${DEB_ARCH}.deb" || true
    done
  fi
  rm -rf "$HOME_DIR"/*.deb "$HOME_DIR/aio" "$HOME_DIR/numa"
  "$BASE_DIR/bin/mysqld" --version
}

write_cnf() {
  mkdir -p "$RUN_DIR"
  cat > "$CNF" <<CNF
[mysqld]
basedir=$BASE_DIR
datadir=$DATA_DIR
socket=$SOCKET
pid-file=$PID_FILE
log-error=$LOG_FILE
port=$DB_PORT
bind-address=127.0.0.1
mysqlx=OFF
default-time-zone=+00:00
character-set-server=utf8mb4
collation-server=utf8mb4_unicode_ci
default-storage-engine=InnoDB
innodb_buffer_pool_size=128M
innodb_redo_log_capacity=64M
max_connections=60
performance_schema=OFF
skip-name-resolve
# No replication on a dev server: skipping the binary log keeps it light and lets the
# app account create triggers (the rollback scenario in shopRoutes.mysql.test.js).
skip-log-bin
log_bin_trust_function_creators=1
CNF
}

is_running() { [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; }

start() {
  [[ -x "$BASE_DIR/bin/mysqld" ]] || install
  write_cnf
  if is_running; then echo "MySQL already running (pid $(cat "$PID_FILE"))"; else
    if [[ ! -d "$DATA_DIR/mysql" ]]; then
      echo "Initialising data directory $DATA_DIR..."
      "$BASE_DIR/bin/mysqld" --defaults-file="$CNF" --initialize-insecure
    fi
    "$BASE_DIR/bin/mysqld" --defaults-file="$CNF" --daemonize >/dev/null
    for _ in $(seq 1 60); do [[ -S "$SOCKET" ]] && break; sleep 0.5; done
    [[ -S "$SOCKET" ]] || { echo "MySQL did not start; see $LOG_FILE" >&2; tail -20 "$LOG_FILE" >&2; exit 1; }
    echo "MySQL $MYSQL_VERSION listening on 127.0.0.1:$DB_PORT"
  fi
  if [[ -z "$DB_PASSWORD" || "$DB_USER" == "root" ]]; then
    echo "Set DB_USER (not root) and DB_PASSWORD in backend/.env to provision the app account." >&2
    return
  fi
  local pw="${DB_PASSWORD//\'/\'\'}"
  mysql_root <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS \`$TEST_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS \`$ACCOUNT_TEST_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$pw';
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$pw';
ALTER USER '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$pw';
ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$pw';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'127.0.0.1', '$DB_USER'@'localhost';
GRANT ALL PRIVILEGES ON \`$TEST_DB\`.* TO '$DB_USER'@'127.0.0.1', '$DB_USER'@'localhost';
GRANT ALL PRIVILEGES ON \`$ACCOUNT_TEST_DB\`.* TO '$DB_USER'@'127.0.0.1', '$DB_USER'@'localhost';
FLUSH PRIVILEGES;
SQL
  echo "Databases \`$DB_NAME\` + \`$TEST_DB\` + \`$ACCOUNT_TEST_DB\` ready for '$DB_USER'."
}

stop() {
  if is_running; then
    "$BASE_DIR/bin/mysqladmin" --no-defaults --socket="$SOCKET" -uroot shutdown
    echo "MySQL stopped"
  else
    echo "MySQL is not running"
  fi
}

status() {
  if is_running; then echo "running (pid $(cat "$PID_FILE"), port $DB_PORT, data $DATA_DIR)"; else echo "stopped"; exit 3; fi
}

cmd="${1:-status}"; shift || true
case "$cmd" in
  install) install ;;
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  sql) mysql_root "$@" ;;
  *) echo "Usage: $0 {install|start|stop|restart|status|sql}" >&2; exit 1 ;;
esac
