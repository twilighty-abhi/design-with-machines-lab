# Security policy

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private form instead:
[report a vulnerability](https://github.com/twilighty-abhi/design-with-machines-lab/security/advisories/new).

Include the steps to reproduce, the impact, and your distribution, kernel and `bwrap --version`.
This is a volunteer project, so there is no guaranteed response time. Fixes go to `main`, the only supported version.

## What matters most

The server compiles and runs Go code in a bubblewrap sandbox. Reports are especially useful when code sent to
`/api/run` can:

- read host files, environment variables or secrets
- reach the network
- write outside its temporary directory, or outlive its time limit
- get past the memory, process or output limits
- be submitted by another website through the user's browser

## Known limits

Design with Machines Lab is meant for **one user on their own machine**. It has no authentication, and the sandbox has no seccomp
filter and is not a virtual machine. **Do not expose it to the internet or use it as a multi-user service.**
The full threat model and the gaps we know about are in [server/README.md](server/README.md#threat-model).
