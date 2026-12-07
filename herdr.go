// Package herdr embeds Nearhost's panel for the Herdr desktop app: the mod
// folder nearhost that `nearhost herdr install` writes into Herdr's mods
// folder. The files on main are the release; there is no build step.
package herdr

import (
	"embed"
	"io/fs"
)

// Name is the mod's folder name in Herdr's mods folder.
const Name = "nearhost"

// The mod's own files. Herdr writes gpui-kit.d.ts and jsconfig.json into
// every mod folder for editors; they are left out.
//
//go:embed mods/nearhost/mod.json mods/nearhost/*.js mods/nearhost/icons/*.svg
var mod embed.FS

// FS returns the panel, rooted at the mod folder, so "mod.json" names its
// manifest.
func FS() fs.FS {
	sub, err := fs.Sub(mod, "mods/"+Name)
	if err != nil {
		panic(err) // unreachable: the path is embedded
	}
	return sub
}
