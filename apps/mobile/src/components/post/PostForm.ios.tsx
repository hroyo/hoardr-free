import { StyleSheet } from "react-native";
import { Host } from "@expo/ui";
import { Button, Form, RNHostView, Section, Text, TextField, useNativeState } from "@expo/ui/swift-ui";
import {
  autocorrectionDisabled,
  background,
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  keyboardType,
  scrollContentBackground,
  submitLabel,
  textInputAutocapitalization,
  tint
} from "@expo/ui/swift-ui/modifiers";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import { PostPhotoStrip, type PostFormProps } from "./PostFormShared";

export type { PostPhoto, PostFormProps } from "./PostFormShared";
export { PostPhotoStrip } from "./PostFormShared";

export function PostForm({
  title,
  description,
  category,
  neighborhood,
  latitude,
  longitude,
  photos,
  busy,
  locating,
  locationBlocked,
  error,
  onTitleChange,
  onDescriptionChange,
  onCategoryChange,
  onNeighborhoodChange,
  onLatitudeChange,
  onLongitudeChange,
  onPickPhotos,
  onTakePhoto,
  onUseArea,
  onOpenSettings,
  onSubmit
}: PostFormProps) {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  const titleState = useNativeState(title);
  const descriptionState = useNativeState(description);
  const categoryState = useNativeState(category);
  const neighborhoodState = useNativeState(neighborhood);
  const latitudeState = useNativeState(latitude);
  const longitudeState = useNativeState(longitude);
  const invalid = busy || title.trim().length === 0;

  return (
    <Host style={styles.host} useViewportSizeMeasurement colorScheme={scheme} seedColor={colorTokens.brandOrange}>
      <Form modifiers={[scrollContentBackground("hidden"), background(colorTokens.background)]}>
        <Section title="The find">
          <TextField
            text={titleState}
            placeholder="Title — solid wood crib"
            onTextChange={onTitleChange}
            modifiers={[textInputAutocapitalization("sentences"), submitLabel("next")]}
          />
          <TextField
            text={descriptionState}
            placeholder="Description, condition, pickup notes"
            axis="vertical"
            onTextChange={onDescriptionChange}
            modifiers={[textInputAutocapitalization("sentences"), submitLabel("next")]}
          />
          <TextField
            text={categoryState}
            placeholder="Category — furniture, baby, tools…"
            onTextChange={onCategoryChange}
            modifiers={[submitLabel("next")]}
          />
          <TextField
            text={neighborhoodState}
            placeholder="Neighborhood"
            onTextChange={onNeighborhoodChange}
            modifiers={[textInputAutocapitalization("words"), submitLabel("next")]}
          />
        </Section>
        <Section title="Approximate location">
          <TextField
            text={latitudeState}
            placeholder="Latitude"
            onTextChange={onLatitudeChange}
            modifiers={[keyboardType("numbers-and-punctuation"), autocorrectionDisabled(), submitLabel("next")]}
          />
          <TextField
            text={longitudeState}
            placeholder="Longitude"
            onTextChange={onLongitudeChange}
            modifiers={[keyboardType("numbers-and-punctuation"), autocorrectionDisabled(), submitLabel("done")]}
          />
          <Button
            label={locating ? "Locating…" : "Use my area"}
            systemImage="location"
            onPress={onUseArea}
            modifiers={[buttonStyle("bordered"), controlSize("large"), tint(colorTokens.scanCyan), disabled(busy || locating)]}
          />
          {locationBlocked ? (
            <Button
              label="Open Settings"
              systemImage="gear"
              onPress={onOpenSettings}
              modifiers={[buttonStyle("bordered"), controlSize("large"), tint(colorTokens.scanCyan)]}
            />
          ) : null}
          <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" }), font({ textStyle: "footnote" })]}>
            Optional. Approximate is fine — never your exact address. Both coordinates are required together.
          </Text>
        </Section>
        <Section title="Photos">
          <Button
            label="Take photo"
            systemImage="camera"
            onPress={onTakePhoto}
            modifiers={[buttonStyle("bordered"), controlSize("large"), tint(colorTokens.scanCyan), disabled(busy || photos.length >= 4)]}
          />
          <Button
            label={photos.length > 0 ? `Choose photos (${photos.length}/4)` : "Add photos"}
            systemImage="photo"
            onPress={onPickPhotos}
            modifiers={[buttonStyle("bordered"), controlSize("large"), tint(colorTokens.scanCyan), disabled(busy || photos.length >= 4)]}
          />
          {photos.length > 0 ? (
            <RNHostView matchContents={{ vertical: true }} boundedByHost>
              <PostPhotoStrip photos={photos} />
            </RNHostView>
          ) : null}
          <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" }), font({ textStyle: "footnote" })]}>
            Up to four honest photos. Metadata is stripped before upload.
          </Text>
        </Section>
        {error ? (
          <Section>
            <Text modifiers={[foregroundStyle(colorTokens.dangerRedText), font({ textStyle: "footnote" })]}>{error}</Text>
          </Section>
        ) : null}
        <Section>
          <Button
            label={busy ? "Posting…" : "Post listing"}
            systemImage="paperplane.fill"
            onPress={onSubmit}
            modifiers={[buttonStyle("borderedProminent"), controlSize("large"), tint(colorTokens.brandOrange), disabled(invalid)]}
          />
        </Section>
      </Form>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { flex: 1 }
});
