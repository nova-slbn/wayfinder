# Rebuild the offline map

The reader and route data here adapt the unpublished slbn workshop reader. The product checkout owns both copies of the content. With the slbn checkout path in SLBN, run the following from the workshop repository.

```sh
python3 tools/map/build.py "$SLBN"
python3 tools/map/build.py "$SLBN" "$SLBN/workshop.html"
cmp docs/project-map.html "$SLBN/workshop.html"
```

The generator reads the current slbn design palette and extracts each range from the local workshop Git revision in routes.json. Commit product changes first, then update that revision, methods, references and affected edges together. Verify with `git show REVISION:PATH`. The repository has no configured remote. Source anchors address embedded excerpts within the offline reader. Recheck access and arrange a shareable revision link before publication.

Open each route, select a station, inspect its code, return to the method and close. Confirm focus returns to the station. Try a keyboard and a narrow touch screen. Trace a declined trial, a changed branch tip and a changed merge tree as well as the successful path.
