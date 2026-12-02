---
title : "Running as a Systemd service"
date: 2021-02-01T00:00:00Z
layout: docs
menu:
  docs:
    parent: "infrastructure-guides"
weight: 320
---

This guide will get you running Litestream as a systemd service on Debian-based
operating systems such as Ubuntu. Running as a background service means that
Litestream will always run in the background and restart automatically if the
server restarts. It assumes you are comfortable with using a command line.


## Prerequisites

This guide assumes you have read the [_Getting Started_](/getting-started)
tutorial already. Please read that to understand the basic operation of Litestream.


### Install Litestream & SQLite

Before continuing, [please install Litestream](/install/linux).

You will also need [SQLite](https://sqlite.org/) installed for this guide. It
comes packaged with some operating systems such as macOS but you may need to
install it separately.


### Creating an S3 bucket

If you don't already have an Amazon AWS account, you can go
[https://aws.amazon.com/](https://aws.amazon.com/) and click "Create Account".
Once you have an account, you'll need to [create an AWS IAM user][iam] with
_programmatic access_ and with `AmazonS3FullAccess` permissions. After creating
the user, you should have an **access key id** and a **secret access key**. We
will use those in one of the steps below.

You'll also need to create a bucket in AWS S3. You'll need to create a unique
name for your bucket. In this guide, we'll name our bucket
`"mybkt.litestream.io"` but replace that with your bucket name in the examples
below.

[iam]: https://docs.aws.amazon.com/IAM/latest/UserGuide/id_users_create.html


## Configuration file

When running as a systemd service, we'll configure Litestream using a
[configuration file](/reference/config) instead of command line flags so we
don't need to edit the service definition. The default path for the Litestream
configuration is `/etc/litestream.yml`

Litestream monitors one or more _databases_ and each of those databases
replicates to one or more _replicas_. First, we'll create a basic configuration
file. Make sure to replace your AWS credentials with your own, the bucket name
with your bucket name, and update `MYUSER` to your local Linux username.

```
sudo tee /etc/litestream.yml >/dev/null <<EOF
access-key-id:     AKIAxxxxxxxxxxxxxxxx
secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx

dbs:
  - path: /home/MYUSER/friends.db
    replica:
      url: s3://mybkt.litestream.io/friends.db
      sync-interval: 1s
EOF
```

This configuration specifies that we want Litestream to monitor our
`friends.db` database in our home directory and continuously replicate it to
our `mybkt.litestream.io` S3 bucket.

After changing our configuration, we'll need to restart the Litestream service
for it to register the change:

```
sudo systemctl restart litestream
```

## Writing to our database

Now that Litestream is running in the background, let's create our `friends.db`
database:

```sh
sqlite3 friends.db
```

We'll create a simple table to store our friends' names:

```sql
CREATE TABLE friends (name TEXT);
```

Then we'll insert some rows:

```
INSERT INTO friends (name) VALUES ('Cory');
INSERT INTO friends (name) VALUES ('Kelly');
```

Then type `.quit` or hit `CTRL-D` to exit the `sqlite3` session.


## Simulating a disaster

Next, we'll simulate a catastrophic server failure by stopping Litestream:

```sh
sudo systemctl stop litestream
```

And then we'll delete our database:

```sh
rm -rf friends.db friends.db-shm friends.db-wal .friends.db-litestream
```

This is the state our server would be in if it had crashed and we had rebuilt it
but lost our data.


## Restoring our database

Our Litestream service and configuration file are still in place so we can
easily restore our database. Simply run the `restore` command with our database
path:

```sh
litestream restore friends.db
```

Litestream will find the database in the configuration file and restore the most
recent copy it has from its S3 replica.

You can verify that your data is all there by connecting with SQLite:

```
sqlite3 friends.db
```

And querying for your data:

```
SELECT * FROM friends;
Cory
Kelly
```


## Optional systemd hardening

{{< since version="0.5.19" >}} The packaged `litestream.service` keeps its
existing defaults. Hardening is opt-in via a systemd drop-in because database
locations, replica destinations, permissions, credential helpers, and commands
launched with `-exec` vary between installations.

Release archives include an example drop-in at
`etc/litestream-hardening.conf.example` and a hardening guide at
`docs/SYSTEMD.md`. Debian (`.deb`) and RPM (`.rpm`) packages install them at
`/usr/share/doc/litestream/examples/litestream-hardening.conf.example` and
`/usr/share/doc/litestream/SYSTEMD.md`. Package installation does not enable the
example automatically.

### Requirements

The example drop-in requires **systemd 235 or newer** (232 for everything
except `LockPersonality=`) and a system service with mount namespace support.
Confirm support on the target host with `systemd --version` and
`systemd-analyze verify`; unknown directives are not evidence that confinement
is active. See the
[systemd.exec](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html)
manual for directive semantics and platform requirements.

### Example drop-in

```ini
[Service]
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/myapp /var/lib/litestream
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
LockPersonality=true
RestrictRealtime=true
```

### Adapting `ReadWritePaths` and permissions

Read the example before installing it. The `ReadWritePaths` values
(`/var/lib/myapp` and `/var/lib/litestream`) are placeholders that must be
replaced with existing directories for your deployment. For the `friends.db`
example above, set `ReadWritePaths=/home/MYUSER`. `ProtectSystem=strict`
makes the filesystem read-only except for explicitly writable paths and
systemd's API filesystem exceptions.

Include every directory that Litestream or its child processes must write to:

- Each database's parent directory, including its `-wal`, `-shm`, and default
  `.<database>-litestream` metadata directory.
- Any custom `meta-path` or `meta-dir` directory and each local file replica
  directory.
- Directories for the control socket, temporary files, restore output, and logs
  or other files written by the `-exec` command or credential helpers, as
  applicable. If you enable the control socket, consider setting
  `RuntimeDirectory=litestream` in the drop-in and
  `socket.path: /run/litestream/litestream.sock` instead of granting write
  access to all of `/run`.

{{< alert icon="⚠️" text="Allowing only the database file path is insufficient: SQLite and Litestream create and rename adjacent files. Create all listed directories before starting the service, and remember that systemd filesystem allowlists do not grant Unix ownership or permission access." >}}

The example keeps the service's existing user, groups, capabilities, umask,
network access, and `/proc` visibility. To run as an unprivileged account, set
`User=` and `Group=` in the drop-in and grant that account read/write access to
the database directories and access to its replica credentials. Verify that your
application can still write to the database and its `-wal` and `-shm` files.

### Caveats for `-exec` and credential helpers

All confinement directives are inherited by commands launched with `-exec`,
credential helpers, and their child processes:

- `NoNewPrivileges=true` prevents gaining privileges through setuid executables
  or file capabilities.
- Kernel protection directives (`ProtectKernelTunables`, `ProtectKernelModules`,
  `ProtectControlGroups`), `LockPersonality`, and `RestrictRealtime` can also
  affect child programs.

Test the drop-in with your actual application, `-exec` command, and credential
helpers before rolling it out to production.

### Installing and validating the drop-in

Copy `litestream-hardening.conf.example` from
`/usr/share/doc/litestream/examples/` (or from `etc/` in the release archive),
adapt `ReadWritePaths` for your directories, and install it on the target Linux
host:

```sh
cp /usr/share/doc/litestream/examples/litestream-hardening.conf.example .
# Edit litestream-hardening.conf.example to set ReadWritePaths for your host
sudo install -d -m 0755 /etc/systemd/system/litestream.service.d
sudo install -m 0644 litestream-hardening.conf.example /etc/systemd/system/litestream.service.d/hardening.conf
sudo systemctl daemon-reload
systemd-analyze verify litestream.service
systemctl cat litestream.service
sudo systemctl restart litestream.service
journalctl -u litestream.service
```

After restarting the service:

1. Verify that transactions replicate to your configured destination.
2. Restore into a separate allowed directory and check the restored database.
3. Exercise any configured `-exec` command, credential helper, and control
   socket client.
4. Check `journalctl -u litestream.service` for permission, read-only
   filesystem, and namespace errors.

A `systemd-analyze security litestream.service` score alone does not establish
that replication or recovery works.

To disable the drop-in while preserving any other drop-ins, rename
`hardening.conf` to `hardening.conf.disabled`, reload systemd, and restart the
service:

```sh
sudo mv /etc/systemd/system/litestream.service.d/hardening.conf \
  /etc/systemd/system/litestream.service.d/hardening.conf.disabled
sudo systemctl daemon-reload
sudo systemctl restart litestream.service
```

### Additional restrictions

The following stricter directives are deliberately omitted from the example
drop-in. Add them only after validating replication, restore, and application
behavior on your deployment:

- `PrivateTmp=true` — gives the service and its child processes a private
  `/tmp` and `/var/tmp`, which can hide a control socket or application files
  from external clients.
- `ProtectHome=true` — can hide databases or credentials stored in home
  directories.
- `ProcSubset=pid` — hides system information used by process metrics.
- `RestrictSUIDSGID=true` — can prevent creation of setgid metadata directories.
- `SystemCallFilter` and `RestrictAddressFamilies` — can break child programs
  or credential and network helpers; the `@system-service` syscall group
  requires systemd 239 or newer.
- `MemoryDenyWriteExecute=true` — can break `-exec` commands that use a JIT
  runtime.
- `CapabilityBoundingSet` and a restrictive `UMask` — can change database
  access, restored-file permissions, or application behavior.


## Further reading

You now have a production-ready replication setup using SQLite and Litestream.
Please see the [Reference](/reference) section for more configuration options.


## See Also

- [How It Works](/how-it-works) - Understanding WAL, checkpoints, and replication
- [Troubleshooting](/docs/troubleshooting) - Common issues and solutions
- [Tips & Caveats](/tips) - Important production considerations
