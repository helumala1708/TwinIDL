"""Features beyond accounts are mounted here, one module each."""


def mount(api):
    from . import items
    items.mount(api)
    from . import brain
    brain.mount(api)
    from . import connect, memory, windows
    memory.mount(api, windows.seal, windows.unseal)
    connect.mount(api, windows.seal, windows.unseal)
