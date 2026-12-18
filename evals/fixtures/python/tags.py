def add_tag(tags, label):
    if label in tags:
        return False
    tags.append(label.strip())
    return True


def import_tags(tags, labels):
    count = 0
    for label in labels:
        value = label.strip()
        if value and value not in tags:
            tags.append(value)
            count += 1
    return count
